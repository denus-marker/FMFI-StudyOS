import csv
import io
import json
import sqlite3
import zlib
from contextlib import contextmanager
from uuid import uuid4
from zipfile import ZIP_DEFLATED, BadZipFile, ZipFile

from fastapi import APIRouter, Form, Request, UploadFile
from fastapi.encoders import jsonable_encoder
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel
from sqlalchemy import select
from starlette.background import BackgroundTask

from app.api.v1.system import DB
from app.core.errors import fail
from app.models import Note
from app.models.cards import Card
from app.models.practice import Attempt, Quiz
from app.services.archive import reset, restore, snapshot

router = APIRouter(tags=["backup"])


@contextmanager
def archive_errors():
    try:
        yield
    except OSError:
        fail(507, "storage", "Проверьте доступ к файлам и свободное место.")
    except (ValueError, TypeError, BadZipFile, sqlite3.Error, RuntimeError, EOFError, zlib.error):
        fail(422, "invalid_backup", "Архив повреждён или несовместим с этой версией StudyOS.")


@router.post("/backup/export")
def export(request: Request):
    settings = request.app.state.settings
    path = settings.resolved_data_dir / "backups" / f"{uuid4()}.zip"
    with archive_errors():
        snapshot(settings, path)
    return FileResponse(path, filename="StudyOS.zip", background=BackgroundTask(path.unlink))


@router.post("/backup/import")
def import_zip(request: Request, file: UploadFile, confirm: str = Form("")):
    with archive_errors():
        return restore(request.app, file.file, confirm)


class Reset(BaseModel):
    confirm: bool
    phrase: str


@router.post("/backup/reset")
def clear(request: Request, body: Reset):
    if not body.confirm or body.phrase != "RESET":
        fail(409, "confirm", "Подтвердите очистку и введите RESET.")
    with archive_errors():
        return reset(request.app)


def download(content, filename, kind):
    return Response(
        content,
        media_type=kind,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def cell(value):
    text = str(value or "")
    return "'" + text if text.lstrip().startswith(("=", "+", "-", "@")) else text


@router.get("/export/cards")
def cards_csv(db: DB):
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["front", "back", "tags", "subject_id", "document_id", "page", "next_due_at"])
    for c in db.scalars(select(Card)):
        writer.writerow(
            [
                cell(c.front),
                cell(c.back),
                cell(", ".join(c.tags)),
                cell(c.subject_id),
                cell(c.document_id),
                c.page,
                c.next_due_at.isoformat(),
            ]
        )
    return download(buf.getvalue().encode("utf-8-sig"), "cards.csv", "text/csv")


@router.get("/export/notes")
def notes_zip(db: DB):
    buf = io.BytesIO()
    with ZipFile(buf, "w", compression=ZIP_DEFLATED) as z:
        for i, n in enumerate(db.scalars(select(Note).order_by(Note.created_at)), 1):
            z.writestr(f"note-{i}.md", f"# {n.title}\n\n{n.body_md}\n")
    return download(buf.getvalue(), "notes.zip", "application/zip")


@router.get("/export/exams")
def exams_json(db: DB):
    data = {
        "quizzes": list(db.scalars(select(Quiz))),
        "attempts": list(db.scalars(select(Attempt))),
    }
    return download(
        json.dumps(jsonable_encoder(data), ensure_ascii=False, indent=2),
        "exams.json",
        "application/json",
    )
