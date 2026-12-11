import asyncio
import json
import sys

from sqlalchemy import delete, select, text, update
from sqlalchemy.orm import Session

from app.models import Document, DocumentPage, Job, Note


def file_path(settings, name):
    root = (settings.resolved_data_dir / "files").resolve()
    path = (root / name).resolve()
    if path.parent != root or path.suffix != ".pdf":
        raise ValueError("Unsafe stored filename")
    return path


def delete_document(db, document):
    from app.services.ai.retrieval import forget_document

    # DB deletion is atomic. A crash before file cleanup is recovered at startup.
    name = document.stored_filename
    db.execute(
        update(Note)
        .where(Note.document_id == document.id)
        .values(source_deleted=True, document_id=None)
    )
    for job in db.scalars(select(Job)):
        if job.input_json.get("document_id") == document.id:
            if job.kind == "pdf_import":
                db.delete(job)
            elif job.status in ("queued", "running"):
                job.status, job.error_message = "cancelled", "Источник удалён."
    forget_document(db, document.id)
    db.execute(text("DELETE FROM document_search WHERE document_id=:id"), {"id": document.id})
    db.delete(document)
    return name


async def run_parser(mode, path, timeout):
    process = await asyncio.create_subprocess_exec(
        sys.executable,
        "-m",
        "app.services.pdf_extract",
        mode,
        str(path),
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL,
    )
    try:
        output, _ = await asyncio.wait_for(process.communicate(), timeout)
        data = json.loads(output)
        if process.returncode:
            raise ValueError(data.get("error", "Не удалось обработать PDF."))
        return data
    finally:
        if process.returncode is None:
            process.kill()
            await process.wait()


async def worker(app):
    from app.services.ai.retrieval import enqueue_index, sync_chunks
    from app.services.ai.tutor import execute

    while True:
        if getattr(app.state, "maintenance", False):
            await asyncio.sleep(0.3)
            continue
        with Session(app.state.engine) as db:
            job = db.scalar(select(Job).where(Job.status == "queued").order_by(Job.created_at))
            if job:
                job_id = job.id
                kind = job.kind
                if kind != "pdf_import":
                    job.status = "running"
                    db.commit()
                else:
                    doc_id = job.input_json["document_id"]
                    doc = db.get(Document, doc_id)
                    if not doc:
                        db.delete(job)
                        db.commit()
                        continue
                    name = doc.stored_filename
                    job.status = "running"
                    doc.status = "extracting"
                    db.commit()
            else:
                job_id = None
        if job_id is None:
            await asyncio.sleep(0.3)
            continue
        if kind != "pdf_import":
            try:
                await execute(app, job_id)
            except asyncio.CancelledError:
                raise
            except Exception as error:
                with Session(app.state.engine) as db:
                    if (job := db.get(Job, job_id)) and job.status == "running":
                        job.status, job.error_message = "failed", str(error)[:500]
                        db.commit()
            continue
        try:
            data = await run_parser("extract", file_path(app.state.settings, name), 1200)
            with Session(app.state.engine) as db:
                job, doc = db.get(Job, job_id), db.get(Document, doc_id)
                if not job or not doc:
                    continue
                studied = {
                    p.page_number: p.studied_at
                    for p in db.scalars(
                        select(DocumentPage).where(DocumentPage.document_id == doc_id)
                    )
                }
                db.execute(delete(DocumentPage).where(DocumentPage.document_id == doc_id))
                db.execute(
                    text("DELETE FROM document_search WHERE document_id=:id"), {"id": doc_id}
                )
                for page in data["pages"]:
                    db.add(
                        DocumentPage(
                            document_id=doc_id, **page, studied_at=studied.get(page["page_number"])
                        )
                    )
                    db.execute(
                        text(
                            "INSERT INTO document_search(document_id,page_number,text) "
                            "VALUES(:id,:page,:text)"
                        ),
                        {"id": doc_id, "page": page["page_number"], "text": page["text"]},
                    )
                partial = any(
                    p["quality_status"] in ("partial", "unreadable")
                    or p["ocr_status"] == "done_eng_only"
                    for p in data["pages"]
                )
                doc.status = "partial" if partial else "ready"
                doc.error_message = (
                    "Нужна проверка текста/OCR. Tesseract: brew install tesseract tesseract-lang."
                    if partial
                    else None
                )
                job.status, job.progress, job.result_json = "complete", 100, {"document_id": doc_id}
                db.flush()
                sync_chunks(db, doc_id)
                if app.state.settings.auto_embed:
                    enqueue_index(db, doc_id)
                db.commit()
        except asyncio.CancelledError:
            raise
        except Exception as error:
            with Session(app.state.engine) as db:
                job, doc = db.get(Job, job_id), db.get(Document, doc_id)
                if job:
                    job.status, job.error_message = "failed", str(error)[:500]
                if doc:
                    doc.status, doc.error_message = "failed", str(error)[:500]
                db.commit()


def recover(app):
    from app.services.ai.retrieval import sync_chunks

    with Session(app.state.engine) as db:
        for job in db.scalars(select(Job).where(Job.status == "running")):
            job.status = "interrupted"
            job.error_message = "Обработка прервана перезапуском. Повторите задание."
            doc = (
                db.get(Document, job.input_json.get("document_id"))
                if job.kind == "pdf_import"
                else None
            )
            if doc and job.kind == "pdf_import":
                doc.status, doc.error_message = "failed", job.error_message
        for doc in db.scalars(select(Document)):
            sync_chunks(db, doc.id)
        known = {d.stored_filename for d in db.scalars(select(Document))}
        db.commit()
    for path in (app.state.settings.resolved_data_dir / "files").iterdir():
        if path.name not in known and path.is_file():
            path.unlink()
