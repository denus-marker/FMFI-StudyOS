from uuid import uuid4

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field, StrictInt
from sqlalchemy import select, update

from app.api.v1.system import DB
from app.core.errors import fail
from app.db.base import utcnow
from app.models.practice import Attempt, Quiz
from app.services.ai.config import provider
from app.services.ai.ollama import AIError
from app.services.practice import CHOICE, Exam, Feedback, enqueue, structured

router = APIRouter(tags=["exams"])


def require(db, model, key):
    obj = db.get(model, key)
    if not obj:
        fail(404, "missing", "Запись не найдена.")
    return obj


def summary(q):
    return dict(
        id=q.id,
        title=q.title,
        created_at=q.created_at,
        document_id=q.document_id,
        subject_id=q.subject_id,
        kind=q.config["kind"],
        difficulty=q.config["difficulty"],
        count=len(q.questions),
        language=q.config["language"],
    )


def questions(q, indices):
    return [
        {"index": i, **{k: q.questions[i][k] for k in ("kind", "question", "options")}}
        for i in indices
    ]


def report(db, a):
    q = require(db, Quiz, a.quiz_id)
    rows = a.results or []
    return {
        **summary(q),
        "id": a.id,
        "quiz_id": q.id,
        "submitted_at": a.submitted_at,
        "questions": questions(q, a.indices),
        "results": rows,
        "score": round(sum(r["score"] for r in rows) / len(rows), 1) if rows else None,
    }


@router.post("/quizzes/generate", status_code=202)
def create(body: Exam, db: DB):
    return enqueue(db, body, "quiz")


@router.get("/quizzes")
def quizzes(db: DB):
    return [summary(q) for q in db.scalars(select(Quiz).order_by(Quiz.created_at.desc()))]


@router.get("/quizzes/{key}")
def quiz(key: str, db: DB):
    q = require(db, Quiz, key)
    return {**summary(q), "questions": questions(q, range(len(q.questions)))}


class Start(BaseModel):
    retry: str | None = None
    indices: list[StrictInt] | None = None


@router.post("/quizzes/{key}/attempts", status_code=201)
def start(key: str, db: DB, body: Start = Start()):
    q = require(db, Quiz, key)
    allowed = list(range(len(q.questions)))
    if body.retry:
        old = require(db, Attempt, body.retry)
        if old.quiz_id != key or not old.results:
            fail(422, "retry", "Выберите завершённую попытку.")
        allowed = [r["index"] for r in old.results if r["score"] < 100]
    indices = allowed if body.indices is None else body.indices
    if not indices or len(set(indices)) != len(indices) or not set(indices) <= set(allowed):
        fail(422, "selection", "Выберите вопросы для повторения.")
    a = Attempt(quiz_id=key, indices=indices)
    db.add(a)
    db.commit()
    return report(db, a)


@router.get("/attempts")
def history(db: DB):
    return [report(db, a) for a in db.scalars(select(Attempt).order_by(Attempt.created_at.desc()))]


@router.get("/attempts/{key}")
def attempt(key: str, db: DB):
    return report(db, require(db, Attempt, key))


class Submission(BaseModel):
    answers: list[list[StrictInt] | str] = Field(min_length=1, max_length=15)


@router.post("/attempts/{key}/submit")
async def submit(key: str, body: Submission, db: DB, request: Request):
    a = require(db, Attempt, key)
    if a.submitted_at:
        fail(409, "submitted", "Попытка уже завершена.")
    q = require(db, Quiz, a.quiz_id)
    indices = a.indices
    if len(indices) != len(body.answers):
        fail(422, "incomplete", "Укажите ответ на каждый вопрос.")
    data = [q.questions[i] for i in indices]
    language = q.config["language"]
    db.close()
    results = []
    for i, item, answer in zip(indices, data, body.answers, strict=True):
        row = {
            **item,
            "id": str(uuid4()),
            "index": i,
            "answer": answer,
            "manual": False,
            "missing": [],
            "feedback": "",
            "ai_score": None,
        }
        if item["kind"] in CHOICE:
            if (
                not isinstance(answer, list)
                or not answer
                or len(set(answer)) != len(answer)
                or not set(answer) <= set(range(len(item["options"])))
                or (item["kind"] == "single_choice" and len(answer) != 1)
            ):
                fail(422, "answer", "Проверьте выбранные варианты.")
            row["score"] = 100 if set(answer) == set(item["correct"]) else 0
            row["feedback"] = item["rubric"]
            if not row["score"]:
                row["missing"] = [item["concept"]]
        else:
            if not isinstance(answer, str) or not answer.strip() or len(answer) > 4000:
                fail(422, "answer", "Введите ответ до 4000 символов.")
            try:
                ai = provider(request.app)
                if not (await ai.health())["chat_ready"]:
                    raise AIError("Ollama недоступна.")
                grade = await structured(
                    ai, "grade", {**item, "language": language, "answer": answer}, Feedback
                )
                row.update(grade.model_dump(), ai_score=grade.score)
            except AIError as e:
                fail(503, "grading", f"{e} Ответы можно отправить повторно.")
        results.append(row)
    changed = db.execute(
        update(Attempt)
        .where(Attempt.id == key, Attempt.submitted_at.is_(None))
        .values(results=results, submitted_at=utcnow())
    )
    if not changed.rowcount:
        fail(409, "submitted", "Попытка уже завершена.")
    db.commit()
    return report(db, require(db, Attempt, key))


class Override(BaseModel):
    attempt_id: str
    score: StrictInt = Field(ge=0, le=100)


@router.patch("/attempt-answers/{key}/grade")
def override(key: str, body: Override, db: DB):
    a = require(db, Attempt, body.attempt_id)
    for row in a.results or []:
        if row["id"] == key and row["kind"] not in CHOICE:
            a.results = [
                {**r, "score": body.score, "manual": True} if r["id"] == key else r
                for r in a.results
            ]
            db.commit()
            return report(db, a)
    fail(422, "grade", "Пересмотр доступен только для открытых ответов.")
