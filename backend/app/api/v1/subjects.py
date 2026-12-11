from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Query, Request, Response
from sqlalchemy import delete, func, select, update

from app.api.v1.system import DB
from app.core.errors import fail
from app.db.base import utcnow
from app.models import Document, Note, Subject, Task
from app.models.cards import Card
from app.models.practice import Quiz
from app.schemas.planner import SubjectCreate, SubjectPatch, SubjectRead
from app.services.library import delete_document, file_path
from app.services.planner import require_subject, subject_read

router = APIRouter(prefix="/subjects", tags=["subjects"])


@router.get("", response_model=list[SubjectRead])
def list_subjects(
    db: DB, q: str = "", archived: bool = False, sort: Literal["name", "newest", "oldest"] = "name"
):
    query = select(Subject).where(
        Subject.archived_at.is_not(None) if archived else Subject.archived_at.is_(None)
    )
    if q.strip():
        query = query.where(func.instr(func.casefold(Subject.name), q.strip().casefold()) > 0)
    order = {
        "name": func.casefold(Subject.name),
        "newest": Subject.created_at.desc(),
        "oldest": Subject.created_at,
    }[sort]
    return [subject_read(db, s) for s in db.scalars(query.order_by(order, Subject.id))]


@router.post("", response_model=SubjectRead, status_code=201)
def create_subject(body: SubjectCreate, db: DB):
    value = Subject(**body.model_dump())
    db.add(value)
    db.commit()
    db.refresh(value)
    return subject_read(db, value)


@router.get("/{subject_id}", response_model=SubjectRead)
def get_subject(subject_id: UUID, db: DB):
    return subject_read(db, require_subject(db, str(subject_id)))


@router.patch("/{subject_id}", response_model=SubjectRead)
def update_subject(subject_id: UUID, body: SubjectPatch, db: DB):
    value = require_subject(db, str(subject_id))
    changes = body.model_dump(exclude_unset=True)
    if "archived" in changes:
        archived = changes.pop("archived")
        if archived and value.archived_at is None:
            value.archived_at = utcnow()
        elif not archived:
            value.archived_at = None
    for key, item in changes.items():
        setattr(value, key, item)
    db.commit()
    db.refresh(value)
    return subject_read(db, value)


@router.delete("/{subject_id}", status_code=204)
def delete_subject(
    subject_id: UUID,
    db: DB,
    request: Request,
    confirm: Annotated[bool, Query()] = False,
    mode: Literal["keep_tasks", "delete_all"] | None = None,
):
    value = require_subject(db, str(subject_id))
    if not confirm or mode is None:
        fail(
            409, "confirmation_required", "Подтвердите удаление и выберите, что делать с задачами."
        )
    documents = list(db.scalars(select(Document).where(Document.subject_id == value.id)))
    notes = list(db.scalars(select(Note).where(Note.subject_id == value.id)))
    if mode == "keep_tasks" and (
        documents
        or notes
        or db.scalar(select(Card.id).where(Card.subject_id == value.id))
        or db.scalar(select(Quiz.id).where(Quiz.subject_id == value.id))
    ):
        fail(
            409,
            "subject_has_content",
            "У предмета есть учебные материалы. Выберите архив или удаление всего содержимого.",
        )
    names = []
    if mode == "delete_all":
        for note in notes:
            db.delete(note)
        db.flush()
        for doc in documents:
            names.append(delete_document(db, doc))
        db.execute(delete(Task).where(Task.subject_id == value.id))
    else:
        db.execute(update(Task).where(Task.subject_id == value.id).values(subject_id=None))
    db.delete(value)
    db.commit()
    for name in names:
        file_path(request.app.state.settings, name).unlink(missing_ok=True)
    return Response(status_code=204)
