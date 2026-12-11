from typing import Literal

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from app.core.errors import fail
from app.db.base import utcnow
from app.models import Subject, Task
from app.schemas.planner import SubjectRead, TaskRead
from app.services.time import day_bounds

TaskView = Literal["all", "active", "today", "week", "overdue", "completed"]
TaskSort = Literal["due", "priority", "newest"]


def require_subject(db: Session, subject_id: str):
    value = db.get(Subject, str(subject_id))
    if value is None:
        fail(404, "subject_not_found", "Предмет не найден.")
    return value


def require_task(db: Session, task_id: str):
    value = db.get(Task, str(task_id))
    if value is None:
        fail(404, "task_not_found", "Задача не найдена.")
    return value


def subject_read(db: Session, value: Subject):
    total, pending = db.execute(
        select(
            func.count(Task.id),
            func.coalesce(func.sum(case((Task.status != "done", 1), else_=0)), 0),
        ).where(Task.subject_id == value.id)
    ).one()
    return SubjectRead.model_validate(value).model_copy(
        update={
            "task_count": total,
            "pending_tasks": pending,
        }
    )


def task_read(db: Session, value: Task):
    result = TaskRead.model_validate(value)
    subject = db.get(Subject, value.subject_id) if value.subject_id else None
    return result.model_copy(
        update={
            "subject_name": subject.name if subject else None,
            "subject_color": subject.color if subject else None,
        }
    )


def task_query(view: TaskView, sort: TaskSort, subject_id=None, search="", now=None):
    now = now or utcnow()
    query = select(Task)
    if subject_id:
        query = query.where(Task.subject_id == str(subject_id))
    if search:
        query = query.where(func.instr(func.casefold(Task.title), search.strip().casefold()) > 0)
    if view == "completed":
        query = query.where(Task.status == "done")
    elif view != "all":
        query = query.where(Task.status != "done")
    if view in {"today", "week"}:
        start, end = day_bounds(now, 7 if view == "week" else 1)
        query = query.where(Task.due_at >= start, Task.due_at < end)
    elif view == "overdue":
        query = query.where(Task.due_at < now)
    priority = case((Task.priority == "high", 0), (Task.priority == "medium", 1), else_=2)
    if sort == "newest":
        return query.order_by(Task.created_at.desc(), Task.id)
    if sort == "priority":
        return query.order_by(priority, Task.due_at.asc().nulls_last(), Task.created_at, Task.id)
    return query.order_by(Task.due_at.asc().nulls_last(), priority, Task.created_at, Task.id)
