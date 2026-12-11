from fastapi import APIRouter
from sqlalchemy import func, select

from app.api.v1.system import DB
from app.db.base import utcnow
from app.models import Subject, Task
from app.services.planner import subject_read, task_query, task_read
from app.services.time import day_bounds

router = APIRouter(prefix="/stats", tags=["stats"])


@router.get("/overview")
def overview(db: DB):
    now = utcnow()
    start, end = day_bounds(now)
    pending = Task.status != "done"

    def count(*conditions):
        return db.scalar(select(func.count(Task.id)).where(*conditions)) or 0

    # The plan prioritises overdue work, then nearest deadlines and manual priority.
    plan = list(db.scalars(task_query("active", "due", now=now).limit(5)))
    upcoming = list(
        db.scalars(task_query("active", "due", now=now).where(Task.due_at.is_not(None)).limit(8))
    )
    subjects = list(
        db.scalars(
            select(Subject)
            .where(Subject.archived_at.is_(None))
            .order_by(Subject.created_at.desc(), Subject.id)
            .limit(4)
        )
    )
    recent_subjects = db.scalars(select(Subject).order_by(Subject.updated_at.desc()).limit(5))
    recent_tasks = db.scalars(select(Task).order_by(Task.updated_at.desc()).limit(5))
    activity = [
        {"kind": "subject", "updated_at": subject.updated_at, "subject": subject_read(db, subject)}
        for subject in recent_subjects
    ] + [
        {"kind": "task", "updated_at": task.updated_at, "task": task_read(db, task)}
        for task in recent_tasks
    ]
    activity.sort(key=lambda item: item["updated_at"], reverse=True)
    return {
        "as_of": now,
        "subjects_count": db.scalar(
            select(func.count(Subject.id)).where(Subject.archived_at.is_(None))
        )
        or 0,
        "active_tasks_count": count(pending),
        "deadlines_count": count(pending, Task.due_at.is_not(None)),
        "today_count": count(pending, Task.due_at >= start, Task.due_at < end),
        "overdue_count": count(pending, Task.due_at < now),
        "completed_tasks_count": count(Task.status == "done"),
        "today_plan": [task_read(db, task) for task in plan],
        "upcoming_deadlines": [task_read(db, task) for task in upcoming],
        "subjects": [subject_read(db, subject) for subject in subjects],
        "recent_activity": activity[:5],
    }
