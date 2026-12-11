import asyncio
import json
import re
from pathlib import Path

from langdetect import DetectorFactory, LangDetectException, detect_langs
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.models import (
    ChatMessage,
    ChatThread,
    Chunk,
    Document,
    DocumentPage,
    Job,
    StudyExplanation,
    Subject,
)
from app.schemas.ai import ModelAnswer, ModelExplanation
from app.services.ai.config import ai_settings, provider
from app.services.ai.ollama import AIError
from app.services.ai.retrieval import (
    embedding_identity,
    index_documents,
    reference,
    retrieve,
    scope_query,
)

NO_EVIDENCE = {
    "sk": (
        "Vo vybraných materiáloch nie je dostatok podkladov na odpoveď. "
        "Podľa dostupného textu to nemôžem tvrdiť."
    ),
    "ru": (
        "В выбранных материалах недостаточно данных для ответа. "
        "По доступному тексту не могу утверждать."
    ),
    "uk": (
        "У вибраних матеріалах недостатньо даних для відповіді. "
        "За доступним текстом не можу стверджувати."
    ),
    "en": "There is insufficient evidence in the selected materials to answer this question.",
}

DetectorFactory.seed = 0
LANGUAGE_INSTRUCTION = {
    "sk": (
        "Odpovedaj výhradne po slovensky. Všetky vysvetlenia, analógie, príklady, "
        "zhrnutie a otázky musia byť v slovenčine, aj keď je zdroj v angličtine. "
        "Nepíš vysvetlenie po anglicky."
    ),
    "ru": (
        "Отвечай только по-русски: объяснения, аналогии, примеры, резюме и вопросы. "
        "Переводи содержание английских источников, сохраняя технические термины."
    ),
    "uk": (
        "Відповідай виключно українською: пояснення, аналогії, приклади, підсумок "
        "і запитання. Не переходь на російську чи англійську мову джерел."
    ),
    "en": "Write all explanatory content in English.",
}


def validate_language(value, language):
    # Short or ambiguous technical text cannot be classified reliably.
    if len(re.sub(r"[\W\d_]", "", value)) < 180:
        return
    try:
        detected = detect_langs(value[:12000])
    except LangDetectException:
        return
    if detected and detected[0].lang != language and detected[0].prob >= 0.90:
        raise ValueError("Wrong response language")


def progress(app, job_id, amount):
    with Session(app.state.engine) as db:
        if job := db.get(Job, job_id):
            job.progress = amount
            db.commit()


def checked_answer(raw, chunks):
    value = ModelAnswer.model_validate_json(raw)
    if not value.answer.strip():
        raise ValueError("Empty answer")
    by_id = {chunk.id: chunk for chunk in chunks}
    for citation in value.citations:
        if citation.chunk_id not in by_id:
            raise ValueError("Source outside supplied context")
        if citation.quote and " ".join(citation.quote.split()) not in " ".join(
            by_id[citation.chunk_id].text.split()
        ):
            raise ValueError("Quote absent from source")
    if not value.insufficient_evidence and not value.citations:
        raise ValueError("Supported answer requires evidence")
    return value


def explanation_markdown(value, language):
    headings = {
        "sk": [
            "Hlavná myšlienka",
            "Jednoduché vysvetlenie",
            "Dôležité pojmy",
            "Analógia",
            "Praktické príklady",
            "Krátke zhrnutie",
            "Kontrolné otázky",
        ],
        "ru": [
            "Основная идея",
            "Объяснение простыми словами",
            "Важные термины",
            "Аналогия",
            "Практические примеры",
            "Короткое резюме",
            "Проверочные вопросы",
        ],
        "uk": [
            "Основна думка",
            "Просте пояснення",
            "Важливі терміни",
            "Аналогія",
            "Практичні приклади",
            "Короткий підсумок",
            "Контрольні запитання",
        ],
        "en": [
            "Main idea",
            "Plain explanation",
            "Important terms",
            "Analogy",
            "Practical examples",
            "Short summary",
            "Check your understanding",
        ],
    }[language]
    parts = [
        value.main_idea,
        value.plain_explanation,
        "\n".join(f"- {x}" for x in value.terms),
        value.analogy,
        "\n".join(f"{i}. {x}" for i, x in enumerate(value.examples, 1)),
        value.summary,
        "\n".join(f"{i}. {x}" for i, x in enumerate(value.questions, 1)),
    ]
    result = "\n\n".join(
        f"## {heading}\n{part}" for heading, part in zip(headings, parts, strict=True)
    )
    if value.exam_formulation_sk:
        result += "\n\n## Formulácia na ústnu skúšku\n" + value.exam_formulation_sk
    return result


async def structured_answer(ai, messages, chunks, explanation=False, language="sk", level="simple"):
    schema = ModelExplanation if explanation else ModelAnswer
    for attempt in range(2):
        raw = await ai.chat(messages, temperature=0.2, response_schema=schema.model_json_schema())
        try:
            if explanation:
                value = ModelExplanation.model_validate_json(raw)
                if not value.insufficient_evidence and (
                    not value.main_idea.strip()
                    or not value.plain_explanation.strip()
                    or not value.analogy.strip()
                    or any(not x.strip() for x in value.examples + value.questions)
                    or (level == "exam" and not value.exam_formulation_sk.strip())
                ):
                    raise ValueError("Incomplete explanation")
                if not value.insufficient_evidence:
                    validate_language(
                        " ".join(
                            [
                                value.main_idea,
                                value.plain_explanation,
                                value.analogy,
                                *value.examples,
                                value.summary,
                                *value.questions,
                            ]
                        ),
                        language,
                    )
                raw = json.dumps(
                    {
                        "answer": explanation_markdown(value, language),
                        "citations": [c.model_dump() for c in value.citations],
                        "insufficient_evidence": value.insufficient_evidence,
                    }
                )
            answer = checked_answer(raw, chunks)
            if not explanation and not answer.insufficient_evidence:
                validate_language(answer.answer, language)
            return answer
        except (ValidationError, ValueError):
            if attempt:
                raise AIError(
                    "Модель дважды вернула неверный формат, язык или неподтверждённые источники. "
                    "Ответ не сохранён; повторите запрос или выберите другую модель."
                ) from None
            messages = [
                *messages,
                {
                    "role": "user",
                    "content": (
                        "Your response failed JSON/source validation. Return valid schema JSON "
                        "using only supplied chunk_id values; quotes must be copied exactly. "
                        "If unsupported, use insufficient_evidence=true and citations=[]."
                        + " "
                        + LANGUAGE_INSTRUCTION[language]
                    ),
                },
            ]


async def run_job(app, job_id):
    config = ai_settings(app)
    ai = provider(app, config)
    if hasattr(ai, "on_progress"):

        def received(characters):
            with Session(app.state.engine) as db:
                if (job := db.get(Job, job_id)) and job.status == "running":
                    job.result_json = {"received_characters": characters}
                    db.commit()

        ai.on_progress = received
    with Session(app.state.engine) as db:
        job = db.get(Job, job_id)
        kind, data = job.kind, dict(job.input_json)
        if kind == "flashcards":
            from app.services.cards import Cards
            from app.services.practice import generate

            db.close()
            return await generate(app, ai, job_id, kind, data, Cards)
        if kind == "quiz":
            from app.services.practice import generate

            db.close()
            return await generate(app, ai, job_id, kind, data)
        if kind == "chat":
            thread = db.get(ChatThread, data["thread_id"])
            scope_type, scope_id = thread.scope_type, thread.scope_id
        else:
            scope_type, scope_id = "document", data["document_id"]
        doc_ids = list(
            db.scalars(
                select(Document.id).where(
                    Document.id == scope_id
                    if scope_type == "document"
                    else Document.subject_id == scope_id
                    if scope_type == "subject"
                    else True
                )
            )
        )
        if (scope_type == "document" and not doc_ids) or (
            scope_type == "subject" and not db.get(Subject, scope_id)
        ):
            raise AIError("Источник удалён. Выберите существующую лекцию или предмет.")
        chunks = list(db.scalars(scope_query(scope_type, scope_id)))
        history = []
        if kind == "explain":
            doc = db.get(Document, scope_id)
            document_name = doc.filename_original
            chunks = [c for c in chunks if data["page_from"] <= c.page_start <= data["page_to"]]
            # Bound prompt memory while representing each selected page.
            selected = []
            budget_per_page = 16000 // (data["page_to"] - data["page_from"] + 1)
            truncated = False
            for page_no in range(data["page_from"], data["page_to"] + 1):
                per_page = [c for c in chunks if c.page_start == page_no]
                remaining = budget_per_page
                for chunk in per_page:
                    if remaining <= 0:
                        truncated = True
                        break
                    truncated |= len(chunk.text) > remaining
                    chunk.text = chunk.text[:remaining]
                    selected.append(chunk)
                    remaining -= len(chunk.text)
            chunks = selected
            pages = list(
                db.scalars(
                    select(DocumentPage).where(
                        DocumentPage.document_id == scope_id,
                        DocumentPage.page_number.between(data["page_from"], data["page_to"]),
                    )
                )
            )
            warnings = []
            if any(p.has_images or p.quality_status != "good" for p in pages):
                warnings.append(
                    "Текст/OCR может неполно передавать схемы, таблицы и формулы. "
                    "Проверьте оригинал PDF."
                )
            if truncated:
                warnings.append(
                    "Длинные страницы сокращены для локальной модели; "
                    "объяснение относится только к переданным фрагментам."
                )
        elif kind == "chat":
            # Current user message was committed with the job; only older turns become history.
            past = list(
                db.scalars(
                    select(ChatMessage)
                    .where(
                        ChatMessage.thread_id == data["thread_id"],
                        ChatMessage.created_at < db.get(ChatMessage, data["message_id"]).created_at,
                    )
                    .order_by(ChatMessage.created_at.desc())
                    .limit(10)
                )
            )
            budget = 5000
            for message in past:
                if len(message.content) <= budget:
                    history.append({"role": message.role, "content": message.content})
                    budget -= len(message.content)
            history.reverse()
            warnings = []
    progress(app, job_id, 10)
    health = await ai.health()
    if not health["available"]:
        raise AIError(health["message"])
    if kind == "rag_index" or kind == "chat":
        identity = embedding_identity(health, config.embed_model)
        await index_documents(app, doc_ids, ai, identity, job_id)
        if kind == "rag_index":
            return {"document_id": scope_id, "embedding_model": identity}
    if not health["chat_ready"]:
        raise AIError(
            f"Локальная модель {config.chat_model} не установлена. "
            "Скачайте её в Ollama или выберите установленную."
        )
    if kind == "chat":
        # Resolve follow-ups using the last user question, not assistant claims.
        previous = next((m["content"] for m in reversed(history) if m["role"] == "user"), "")
        retrieval_question = data["content"] + (" " + previous[:1000] if previous else "")
        chunks = await retrieve(app, ai, retrieval_question, scope_type, scope_id, identity)
    progress(app, job_id, 70)
    language = data["language"]
    refs = []
    if chunks:
        prompt_kind = "explain" if kind == "explain" else "tutor"
        prompt = (
            Path(__file__).resolve().parents[2] / "prompts" / f"{prompt_kind}_v1.md"
        ).read_text()
        evidence = [
            {
                "chunk_id": c.id,
                "document_id": c.document_id,
                "physical_page": c.page_start,
                "text": c.text,
            }
            for c in chunks
        ]
        request_data = {
            "language": language,
            "level": data["level"],
            "language_instruction": LANGUAGE_INSTRUCTION[language],
            "question": data.get("content", "Explain the selected pages."),
            "SOURCE_DATA": evidence,
        }
        messages = [
            {"role": "system", "content": prompt},
            *history,
            {"role": "user", "content": json.dumps(request_data, ensure_ascii=False)},
        ]
        answer = await structured_answer(
            ai, messages, chunks, kind == "explain", language, data["level"]
        )
        content = NO_EVIDENCE[language] if answer.insufficient_evidence else answer.answer
        insufficient = answer.insufficient_evidence
        if not insufficient:
            with Session(app.state.engine) as db:
                for citation in answer.citations:
                    c = db.get(Chunk, citation.chunk_id)
                    if c is None or c.text_hash != next(
                        x.text_hash for x in chunks if x.id == c.id
                    ):
                        raise AIError(
                            "Источник удалён или изменён во время ответа. Повторите запрос."
                        )
                    if not any(ref["chunk_id"] == c.id for ref in refs):
                        refs.append({**reference(db, c), "quote": citation.quote})
    else:
        content, insufficient = NO_EVIDENCE[language], True
    with Session(app.state.engine) as db:
        current = db.get(Job, job_id)
        if current is None or current.status != "running":
            return {}
        if kind == "explain":
            result = StudyExplanation(
                document_id=scope_id,
                document_name=document_name,
                page_from=data["page_from"],
                page_to=data["page_to"],
                language=language,
                level=data["level"],
                model=config.chat_model,
                prompt_version="explain_v1",
                content=content,
                source_refs_json=refs,
                insufficient_evidence=insufficient,
            )
            if db.get(Document, scope_id) is None:
                raise AIError("Источник удалён во время генерации.")
            db.add(result)
            db.flush()
            result_data = {"explanation_id": result.id, "warnings": warnings}
        else:
            thread = db.get(ChatThread, data["thread_id"])
            if not thread:
                raise AIError("Диалог удалён.")
            result = ChatMessage(
                thread_id=thread.id,
                role="assistant",
                content=content,
                citations_json=refs,
                model=config.chat_model,
                insufficient_evidence=insufficient,
            )
            thread.updated_at = utcnow()
            db.add(result)
            db.flush()
            result_data = {"thread_id": thread.id, "message_id": result.id}
        current.result_json, current.status, current.progress = result_data, "complete", 100
        db.commit()
    return result_data


async def execute(app, job_id):
    """Poll persisted cancellation; close HTTP stream on cancel, including from another tab."""
    task = asyncio.create_task(run_job(app, job_id))
    try:
        while not task.done():
            await asyncio.wait({task}, timeout=0.2)
            with Session(app.state.engine) as db:
                job = db.get(Job, job_id)
                if job is None or job.status == "cancelled":
                    task.cancel()
                    return
        result = await task
        with Session(app.state.engine) as db:
            if (job := db.get(Job, job_id)) and job.status == "running":
                job.status, job.progress, job.result_json = "complete", 100, result
                db.commit()
    finally:
        if not task.done():
            task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass
