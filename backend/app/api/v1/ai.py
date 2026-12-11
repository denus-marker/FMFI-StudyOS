import asyncio
import json
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Request
from fastapi.encoders import jsonable_encoder
from fastapi.responses import StreamingResponse
from sqlalchemy import func, select, update

from app.api.v1.documents import document
from app.api.v1.system import DB
from app.core.errors import fail
from app.db.base import utcnow
from app.models import (
    ChatMessage,
    ChatThread,
    Chunk,
    Document,
    Job,
    Note,
    Setting,
    StudyExplanation,
)
from app.schemas.ai import AISettingsUpdate, ChatCreate, ExplanationRequest, MessageRequest
from app.services.ai.config import preferences, provider
from app.services.ai.retrieval import enqueue_index, lexical, reference
from app.services.planner import require_subject

router = APIRouter(tags=["local-ai"])
TERMINAL = {"complete", "failed", "cancelled", "interrupted"}


def require_thread(db, id):
    value = db.get(ChatThread, str(id))
    if not value:
        fail(404, "chat_not_found", "Диалог не найден.")
    return value


def require_job(db, id):
    job = db.get(Job, str(id))
    if not job:
        fail(404, "job_not_found", "Задание не найдено.")
    return job


def validate_scope(db, scope_type, scope_id):
    if scope_type == "document":
        document(db, scope_id)
    elif scope_type == "subject":
        require_subject(db, str(scope_id))
    elif scope_id:
        fail(422, "invalid_scope", "Для всех предметов область не указывается.")


def active_chat_job(db, thread_id):
    return db.scalar(
        select(Job).where(
            Job.kind == "chat",
            Job.status.in_(["queued", "running"]),
            Job.input_json["thread_id"].as_string() == thread_id,
        )
    )


def checked_refs(db, refs):
    result = []
    for ref in refs:
        doc = db.get(Document, ref["document_id"])
        result.append({**ref, "source_deleted": doc is None})
    return result


def explanation_read(db, value):
    data = jsonable_encoder(value)
    data["source_refs_json"] = checked_refs(db, value.source_refs_json)
    return data


@router.get("/health/ai")
async def health_ai(request: Request):
    return await provider(request.app).health()


@router.get("/ai/settings")
def get_preferences(request: Request):
    return preferences(request.app)


@router.patch("/ai/settings")
def set_preferences(body: AISettingsUpdate, db: DB, request: Request):
    old = preferences(request.app)
    changed = body.embed_model != old["embed_model"]
    if changed and not body.confirm_reindex:
        fail(
            409,
            "reindex_confirmation",
            "Смена embedding-модели требует подтверждения переиндексации всех PDF.",
        )
    if db.scalar(select(Job.id).where(Job.status == "running", Job.kind != "pdf_import")):
        fail(
            409,
            "ai_busy",
            "Дождитесь завершения или отмените текущее AI-задание перед сменой настроек.",
        )
    value = db.get(Setting, "ai")
    if value is None:
        value = Setting(key="ai", value_json={})
        db.add(value)
    value.value_json = body.model_dump(exclude={"confirm_reindex"})
    if changed:
        db.execute(update(Chunk).values(embedding_model=None, embedding_blob=None))
        for id in db.scalars(select(Document.id)):
            enqueue_index(db, id)
    db.commit()
    return value.value_json


@router.post("/documents/{id}/index", status_code=202)
def index_document(id: UUID, db: DB, force: bool = False):
    document(db, id)
    if force:
        if db.scalar(select(Job.id).where(Job.status == "running", Job.kind != "pdf_import")):
            fail(409, "ai_busy", "Дождитесь завершения или отмените текущее AI-задание.")
        db.execute(
            update(Chunk)
            .where(Chunk.document_id == str(id))
            .values(embedding_model=None, embedding_blob=None)
        )
    job = enqueue_index(db, str(id))
    db.commit()
    return {"job_id": job.id}


@router.get("/documents/{id}/index")
def index_status(id: UUID, db: DB):
    document(db, id)
    total = db.scalar(select(func.count()).select_from(Chunk).where(Chunk.document_id == str(id)))
    embedded = db.scalar(
        select(func.count())
        .select_from(Chunk)
        .where(Chunk.document_id == str(id), Chunk.embedding_blob.is_not(None))
    )
    job = db.scalar(
        select(Job)
        .where(Job.kind == "rag_index", Job.input_json["document_id"].as_string() == str(id))
        .order_by(Job.created_at.desc())
    )
    return {"chunks": total, "embedded": embedded, "job": job}


@router.get("/search")
def keyword_search(
    db: DB,
    q: str = "",
    scope_type: Literal["all", "subject", "document"] = "all",
    scope_id: UUID | None = None,
):
    if scope_type != "all" and scope_id is None:
        fail(422, "scope_required", "Выберите предмет или лекцию.")
    validate_scope(db, scope_type, scope_id)
    return [
        {**reference(db, chunk), "excerpt": chunk.text[:600]}
        for id in lexical(db, q[:4000], scope_type, str(scope_id) if scope_id else None)[:20]
        if (chunk := db.get(Chunk, id))
    ]


@router.post("/explanations", status_code=202)
def explain(body: ExplanationRequest, db: DB):
    doc = document(db, body.document_id)
    if body.page_to > doc.pages_count:
        fail(422, "invalid_pages", "Диапазон выходит за границы PDF.")
    if doc.status in ("queued", "extracting"):
        fail(409, "document_processing", "Дождитесь извлечения текста PDF.")
    job = Job(kind="explain", input_json=jsonable_encoder(body))
    db.add(job)
    db.commit()
    return {"job_id": job.id}


@router.get("/explanations")
def explanations(db: DB, document_id: UUID | None = None):
    query = select(StudyExplanation).order_by(StudyExplanation.created_at.desc())
    if document_id:
        query = query.where(StudyExplanation.document_id == str(document_id))
    return [explanation_read(db, item) for item in db.scalars(query)]


@router.get("/explanations/{id}")
def explanation(id: UUID, db: DB):
    item = db.get(StudyExplanation, str(id))
    if not item:
        fail(404, "explanation_not_found", "Объяснение не найдено.")
    return explanation_read(db, item)


@router.post("/explanations/{id}/note", status_code=201)
def explanation_note(id: UUID, db: DB):
    value = db.get(StudyExplanation, str(id))
    if not value or not value.document_id or not (doc := db.get(Document, value.document_id)):
        fail(
            409, "source_deleted", "Источник удалён. Текст остаётся доступен в истории объяснений."
        )
    note = Note(
        subject_id=doc.subject_id,
        document_id=doc.id,
        page_number=value.page_from,
        title=f"{value.document_name} · {value.page_from}–{value.page_to}"[:200],
        body_md=value.content,
    )
    db.add(note)
    db.commit()
    db.refresh(note)
    return note


@router.get("/chats")
def chats(db: DB):
    return list(db.scalars(select(ChatThread).order_by(ChatThread.updated_at.desc())))


@router.post("/chats", status_code=201)
def create_chat(body: ChatCreate, db: DB):
    validate_scope(db, body.scope_type, body.scope_id)
    seed = None
    if body.explanation_id:
        seed = db.get(StudyExplanation, str(body.explanation_id))
        if not seed or body.scope_type != "document" or seed.document_id != str(body.scope_id):
            fail(422, "invalid_explanation", "Объяснение не относится к выбранной лекции.")
    thread = ChatThread(
        scope_type=body.scope_type,
        scope_id=str(body.scope_id) if body.scope_id else None,
        title=body.title,
    )
    db.add(thread)
    db.flush()
    if seed:
        db.add(
            ChatMessage(
                thread_id=thread.id,
                role="assistant",
                content=seed.content,
                citations_json=seed.source_refs_json,
                model=seed.model,
                insufficient_evidence=seed.insufficient_evidence,
            )
        )
    db.commit()
    db.refresh(thread)
    return thread


@router.get("/chats/{id}/messages")
def messages(id: UUID, db: DB):
    require_thread(db, id)
    result = []
    for message in db.scalars(
        select(ChatMessage).where(ChatMessage.thread_id == str(id)).order_by(ChatMessage.created_at)
    ):
        data = jsonable_encoder(message)
        data["citations_json"] = checked_refs(db, message.citations_json)
        result.append(data)
    return result


@router.post("/chats/{id}/messages", status_code=202)
def ask(id: UUID, body: MessageRequest, db: DB):
    thread = require_thread(db, id)
    validate_scope(db, thread.scope_type, thread.scope_id)
    if active_chat_job(db, str(id)):
        fail(
            409, "chat_busy", "В этом диалоге уже идёт генерация. Дождитесь ответа или отмените её."
        )
    message = ChatMessage(thread_id=thread.id, role="user", content=body.content)
    db.add(message)
    thread.updated_at = utcnow()
    if thread.title == "Новый диалог":
        thread.title = body.content[:100]
    db.flush()
    job = Job(
        kind="chat",
        input_json={**body.model_dump(), "thread_id": thread.id, "message_id": message.id},
    )
    db.add(job)
    db.commit()
    return {"job_id": job.id}


@router.get("/chats/{id}/jobs")
def chat_jobs(id: UUID, db: DB):
    require_thread(db, id)
    return list(
        db.scalars(
            select(Job)
            .where(Job.kind == "chat", Job.input_json["thread_id"].as_string() == str(id))
            .order_by(Job.created_at.desc())
        )
    )


@router.get("/explanation-jobs")
def explanation_jobs(db: DB, document_id: UUID):
    return list(
        db.scalars(
            select(Job)
            .where(
                Job.kind == "explain", Job.input_json["document_id"].as_string() == str(document_id)
            )
            .order_by(Job.created_at.desc())
        )
    )


@router.post("/jobs/{id}/cancel")
def cancel_job(id: UUID, db: DB):
    job = require_job(db, id)
    if job.kind == "pdf_import":
        fail(409, "not_cancellable", "Для PDF доступно удаление лекции или повторная обработка.")
    if job.status not in TERMINAL:
        job.status, job.error_message = "cancelled", "Отменено пользователем."
        db.commit()
        db.refresh(job)
    return job


@router.post("/jobs/{id}/retry", status_code=202)
def retry_job(id: UUID, db: DB):
    old = require_job(db, id)
    if old.status not in ("failed", "cancelled", "interrupted") or old.kind == "pdf_import":
        fail(409, "not_retryable", "Это задание нельзя повторить сейчас.")
    data = old.input_json
    if old.kind == "chat":
        thread = require_thread(db, data["thread_id"])
        validate_scope(db, thread.scope_type, thread.scope_id)
        if active_chat_job(db, thread.id):
            fail(409, "chat_busy", "Уже идёт генерация в этом диалоге.")
    else:
        document(db, data["document_id"])
    job = Job(kind=old.kind, input_json=dict(data))
    db.add(job)
    db.commit()
    return {"job_id": job.id}


@router.get("/jobs/{id}/events")
async def job_events(id: UUID, request: Request, db: DB):
    require_job(db, id)
    db.close()

    # Each read gets a fresh session, including after a browser reconnect.
    async def events():
        from sqlalchemy.orm import Session

        previous = None
        while not await request.is_disconnected():
            with Session(request.app.state.engine) as session:
                job = session.get(Job, str(id))
                if job is None:
                    yield 'event: error\ndata: {"message":"Задание удалено"}\n\n'
                    return
                data = jsonable_encoder(job)
            payload = json.dumps(data, ensure_ascii=False)
            if payload != previous:
                event = (
                    "complete"
                    if data["status"] == "complete"
                    else "error"
                    if data["status"] in TERMINAL
                    else "progress"
                )
                if data["status"] == "running" and (data.get("result_json") or {}).get(
                    "received_characters"
                ):
                    event = "tokens"
                yield f"event: {event}\ndata: {payload}\n\n"
                previous = payload
            if data["status"] in TERMINAL:
                return
            yield ": keepalive\n\n"
            await asyncio.sleep(0.5)

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
