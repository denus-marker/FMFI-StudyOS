from uuid import UUID

from fastapi import APIRouter, Response

from app.api.v1.system import DB
from app.core.errors import fail
from app.db.base import utcnow
from app.models import Task
from app.schemas.planner import TaskCreate, TaskPatch, TaskRead
from app.services.planner import (
    TaskSort,
    TaskView,
    require_subject,
    require_task,
    task_query,
    task_read,
)

router = APIRouter(prefix="/tasks", tags=["tasks"])


def apply_changes(value, changes, db):
    if changes.get("subject_id") is not None:
        changes["subject_id"] = str(changes["subject_id"])
        require_subject(db, changes["subject_id"])
    if "status" in changes:
        if changes["status"] == "done":
            value.completed_at = value.completed_at or utcnow()
        else:
            value.completed_at = None
    for key, item in changes.items():
        setattr(value, key, item)


@router.get("", response_model=list[TaskRead])
def list_tasks(
    db: DB,
    view: TaskView = "all",
    sort: TaskSort = "due",
    subject_id: UUID | None = None,
    q: str = "",
):
    return [task_read(db, t) for t in db.scalars(task_query(view, sort, subject_id, q))]


@router.post("", response_model=TaskRead, status_code=201)
def create_task(body: TaskCreate, db: DB):
    value = Task()
    apply_changes(value, body.model_dump(), db)
    db.add(value)
    db.commit()
    db.refresh(value)
    return task_read(db, value)


@router.get("/{task_id}", response_model=TaskRead)
def get_task(task_id: UUID, db: DB):
    return task_read(db, require_task(db, str(task_id)))


@router.patch("/{task_id}", response_model=TaskRead)
def update_task(task_id: UUID, body: TaskPatch, db: DB):
    value = require_task(db, str(task_id))
    apply_changes(value, body.model_dump(exclude_unset=True), db)
    db.commit()
    db.refresh(value)
    return task_read(db, value)


@router.delete("/{task_id}", status_code=204)
def delete_task(task_id: UUID, db: DB, confirm: bool = False):
    value = require_task(db, str(task_id))
    if not confirm:
        fail(409, "confirmation_required", "Подтвердите удаление задачи.")
    db.delete(value)
    db.commit()
    return Response(status_code=204)
