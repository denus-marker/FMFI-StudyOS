import hashlib
import os
from uuid import UUID, uuid4

from fastapi import APIRouter, File, Form, Request, Response, UploadFile
from fastapi.encoders import jsonable_encoder
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.api.v1.system import DB
from app.core.errors import fail
from app.db.base import utcnow
from app.models import Document, DocumentPage, Job, Note
from app.services.library import delete_document, file_path, run_parser
from app.services.planner import require_subject

router = APIRouter()


def document(db, id):
    item = db.get(Document, str(id))
    if not item:
        fail(404, "document_not_found", "Лекция не найдена.")
    return item


def metadata(db, item):
    result = {
        key: getattr(item, key)
        for key in (
            "id",
            "subject_id",
            "filename_original",
            "sha256",
            "pages_count",
            "status",
            "error_message",
            "created_at",
        )
    }
    job = db.scalar(
        select(Job)
        .where(Job.kind == "pdf_import")
        .order_by(Job.created_at.desc())
        .filter(Job.input_json["document_id"].as_string() == item.id)
    )
    result["job_id"] = job.id if job else None
    return result


@router.post("/documents", status_code=202)
async def upload(
    request: Request, db: DB, subject_id: UUID = Form(...), file: UploadFile = File(...)
):
    require_subject(db, str(subject_id))
    name = f"{uuid4()}.pdf"
    path = file_path(request.app.state.settings, name)
    digest = hashlib.sha256()
    size = 0
    try:
        with path.open("xb") as target:
            while chunk := await file.read(1024 * 1024):
                size += len(chunk)
                if size > min(request.app.state.settings.max_upload_mb, 100) * 1024 * 1024:
                    fail(413, "file_too_large", "Максимальный размер PDF — 100 МБ.")
                digest.update(chunk)
                target.write(chunk)
            target.flush()
            os.fsync(target.fileno())
        try:
            info = await run_parser("validate", path, 30)
        except Exception as error:
            fail(422, "invalid_pdf", f"PDF отклонён: {str(error)[:300]}")
        existing = db.scalar(
            select(Document).where(
                Document.subject_id == str(subject_id), Document.sha256 == digest.hexdigest()
            )
        )
        if existing:
            existing_path = file_path(request.app.state.settings, existing.stored_filename)
            if not existing_path.exists():
                os.replace(path, existing_path)
            return JSONResponse(
                status_code=200,
                content=jsonable_encoder(
                    {
                        "duplicate": True,
                        "document": metadata(db, existing),
                        "job_id": metadata(db, existing)["job_id"],
                    }
                ),
            )
        item = Document(
            subject_id=str(subject_id),
            filename_original=(file.filename or "lecture.pdf")
            .replace("\\", "/")
            .split("/")[-1][:250],
            stored_filename=name,
            sha256=digest.hexdigest(),
            pages_count=info["pages_count"],
            status="queued",
        )
        db.add(item)
        db.flush()
        job = Job(input_json={"document_id": item.id})
        db.add(job)
        db.commit()
        db.refresh(job)
        return {"job_id": job.id, "document": metadata(db, item), "duplicate": False}
    except IntegrityError:
        db.rollback()
        fail(
            409, "import_conflict", "Предмет изменён или PDF уже загружен. Обновите список лекций."
        )
    finally:
        await file.close()
        # Only committed metadata owns the file.
        if db.scalar(select(Document.id).where(Document.stored_filename == name)) is None:
            path.unlink(missing_ok=True)


@router.get("/documents")
def listing(db: DB, subject_id: UUID | None = None):
    query = select(Document).order_by(Document.created_at.desc())
    if subject_id:
        query = query.where(Document.subject_id == str(subject_id))
    return [metadata(db, d) for d in db.scalars(query)]


@router.get("/documents/{id}")
def detail(id: UUID, db: DB):
    return metadata(db, document(db, id))


@router.get("/documents/{id}/file")
def original(id: UUID, db: DB, request: Request):
    item = document(db, id)
    path = file_path(request.app.state.settings, item.stored_filename)
    if not path.is_file():
        fail(404, "file_missing", "Файл отсутствует на диске. Импортируйте оригинал заново.")
    return FileResponse(
        path,
        media_type="application/pdf",
        filename=item.filename_original,
        content_disposition_type="inline",
    )


@router.post("/documents/{id}/reindex", status_code=202)
def reindex(id: UUID, db: DB):
    item = document(db, id)
    current = db.scalar(
        select(Job).where(
            Job.status.in_(["queued", "running"]),
            Job.input_json["document_id"].as_string() == item.id,
        )
    )
    if current:
        return {"job_id": current.id}
    job = Job(input_json={"document_id": item.id})
    item.status, item.error_message = "queued", None
    db.add(job)
    db.commit()
    db.refresh(job)
    return {"job_id": job.id}


@router.delete("/documents/{id}", status_code=204)
def remove(id: UUID, db: DB, request: Request, confirm: bool = False):
    item = document(db, id)
    if not confirm:
        fail(409, "confirmation_required", "Подтвердите удаление лекции и её файла.")
    name = delete_document(db, item)
    db.commit()
    file_path(request.app.state.settings, name).unlink(missing_ok=True)
    return Response(status_code=204)


@router.get("/jobs/{id}")
def job_status(id: UUID, db: DB):
    job = db.get(Job, str(id))
    if not job:
        fail(404, "job_not_found", "Задание не найдено.")
    return job


@router.get("/documents/{id}/pages")
def pages(id: UUID, db: DB, q: str = ""):
    document(db, id)
    # Literal Unicode search is also safe for FTS query punctuation.
    items = db.scalars(
        select(DocumentPage)
        .where(DocumentPage.document_id == str(id))
        .order_by(DocumentPage.page_number)
    )
    return [p for p in items if not q or q.casefold() in p.text.casefold()]


@router.get("/documents/{id}/pages/{number}")
def page(id: UUID, number: int, db: DB):
    item = document(db, id)
    if not 1 <= number <= item.pages_count:
        fail(404, "page_not_found", "Страница не существует.")
    value = db.scalar(
        select(DocumentPage).where(
            DocumentPage.document_id == str(id), DocumentPage.page_number == number
        )
    )
    if not value:
        fail(409, "not_processed", "Страница ещё не обработана.")
    return value


class Studied(BaseModel):
    model_config = ConfigDict(extra="forbid")
    studied: bool


@router.patch("/documents/{id}/pages/{number}")
def studied(id: UUID, number: int, body: Studied, db: DB):
    value = page(id, number, db)
    value.studied_at = utcnow() if body.studied else None
    db.commit()
    db.refresh(value)
    return value


class NoteInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    subject_id: UUID
    document_id: UUID | None = None
    page_number: int | None = Field(default=None, ge=1)
    title: str = Field(min_length=1, max_length=200)
    body_md: str = Field(default="", max_length=100000)

    @field_validator("title")
    @classmethod
    def title_required(cls, value):
        if not value.strip():
            raise ValueError("Введите заголовок")
        return value.strip()


@router.get("/notes")
def notes(db: DB, subject_id: UUID | None = None, document_id: UUID | None = None, q: str = ""):
    query = select(Note).order_by(Note.updated_at.desc())
    if subject_id:
        query = query.where(Note.subject_id == str(subject_id))
    if document_id:
        query = query.where(Note.document_id == str(document_id))
    return [
        n
        for n in db.scalars(query)
        if not q or q.casefold() in (n.title + " " + n.body_md).casefold()
    ]


@router.post("/notes", status_code=201)
def create_note(body: NoteInput, db: DB):
    return save_note(None, body, db)


@router.patch("/notes/{id}")
def save_note(id: UUID | None, body: NoteInput, db: DB):
    require_subject(db, str(body.subject_id))
    if body.document_id:
        doc = document(db, body.document_id)
        if doc.subject_id != str(body.subject_id):
            fail(422, "wrong_subject", "Источник принадлежит другому предмету.")
        if body.page_number and body.page_number > doc.pages_count:
            fail(422, "invalid_page", "Страница не существует.")
    elif body.page_number:
        fail(422, "invalid_page", "Для страницы нужен документ.")
    value = db.get(Note, str(id)) if id else Note()
    if value is None:
        fail(404, "note_not_found", "Заметка не найдена.")
    for key, val in body.model_dump().items():
        setattr(value, key, str(val) if isinstance(val, UUID) else val)
    if body.document_id:
        value.source_deleted = False
    db.add(value)
    db.commit()
    db.refresh(value)
    return value


@router.delete("/notes/{id}", status_code=204)
def delete_note(id: UUID, db: DB, confirm: bool = False):
    value = db.get(Note, str(id))
    if not value:
        fail(404, "note_not_found", "Заметка не найдена.")
    if not confirm:
        fail(409, "confirmation_required", "Подтвердите удаление заметки.")
    db.delete(value)
    db.commit()
    return Response(status_code=204)
