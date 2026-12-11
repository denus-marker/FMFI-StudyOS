from uuid import UUID

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import func, select, text, update

from app.api.v1.exams import require
from app.api.v1.system import DB
from app.core.errors import fail
from app.db.base import utcnow
from app.models import Document, DocumentPage, Setting, Subject
from app.models.cards import Card, Review
from app.models.practice import Attempt, Quiz
from app.services.cards import Rating, schedule
from app.services.practice import Source, Text, enqueue

router = APIRouter(tags=["cards"])


class CardInput(BaseModel):
    subject_id: UUID
    front: Text
    back: Text
    tags: list[Text] = Field(default_factory=list, max_length=20)
    document_id: UUID | None = None
    page: int | None = Field(default=None, ge=1)


class Mark(BaseModel):
    rating: Rating


def save(db, card, body):
    subject = require(db, Subject, str(body.subject_id))
    doc = require(db, Document, str(body.document_id)) if body.document_id else None
    if doc and (subject.id != doc.subject_id or not body.page or body.page > doc.pages_count):
        fail(422, "page", "Проверьте предмет и номер страницы.")
    if body.page and not doc:
        fail(422, "page", "Выберите PDF для этой страницы.")
    if card.document_id != (doc.id if doc else None) or card.page != body.page:
        card.quote = None
    for field, value in body.model_dump(mode="json").items():
        setattr(card, field, value)
    db.add(card)
    db.commit()
    db.refresh(card)
    return card


@router.post("/flashcards", status_code=201)
def create(body: CardInput, db: DB):
    return save(db, Card(), body)


@router.post("/flashcards/generate", status_code=202)
def generate_cards(body: Source, db: DB):
    return enqueue(db, body, "flashcards")


@router.put("/flashcards/{key}")
def edit(key: str, body: CardInput, db: DB):
    return save(db, require(db, Card, key), body)


@router.delete("/flashcards/{key}", status_code=204)
def remove(key: str, db: DB, confirm: bool = False):
    if not confirm:
        fail(409, "confirmation", "Подтвердите удаление карточки.")
    db.delete(require(db, Card, key))
    db.commit()


@router.get("/flashcards")
def cards(db: DB, subject_id: UUID | None = None, due: bool = False):
    query = select(Card).order_by(Card.next_due_at, Card.id)
    if subject_id:
        query = query.where(Card.subject_id == str(subject_id))
    if due:
        query = query.where(Card.next_due_at <= utcnow())
    return list(db.scalars(query))


@router.get("/flashcards/due")
def due(db: DB, subject_id: UUID | None = None):
    return cards(db, subject_id, True)


@router.get("/flashcards/{key}/reviews")
def history(key: str, db: DB):
    require(db, Card, key)
    return list(
        db.scalars(select(Review).where(Review.card_id == key).order_by(Review.created_at.desc()))
    )


@router.post("/flashcards/{key}/reviews")
def review(key: str, body: Mark, db: DB):
    card = require(db, Card, key)
    now = utcnow()
    days, deadline = schedule(now, card.interval, body.rating)
    matched = db.execute(
        update(Card)
        .where(Card.id == key, Card.next_due_at <= now, Card.next_due_at == card.next_due_at)
        .values(interval=days, next_due_at=deadline)
    )
    if not matched.rowcount:
        fail(409, "early", "Карточка уже запланирована на другой день.")
    value = Review(card_id=key, interval=days, due_at=deadline, rating=body.rating)
    db.add(value)
    db.commit()
    db.refresh(value)
    return value


@router.get("/stats/study")
def stats(db: DB):
    count = func.count

    def total(expr, *conditions):
        return db.scalar(select(count(expr)).where(*conditions))

    weak = {}
    scores = []
    answered = 0
    seen = set()
    attempts = db.execute(
        select(Attempt, Quiz)
        .join(Quiz)
        .where(Attempt.submitted_at.is_not(None))
        .order_by(Attempt.submitted_at.desc())
    )
    for a, q in attempts:
        scores.append(
            {
                "id": a.id,
                "title": q.title,
                "date": a.submitted_at,
                "score": round(sum(r["score"] for r in a.results) / len(a.results), 1),
            }
        )
        for row in a.results:
            answered += 1
            identity = q.id, row["index"]
            if identity in seen:
                continue
            seen.add(identity)
            if row["score"] < 100:
                weak.setdefault(
                    (q.id, row["index"]),
                    dict(
                        label=row["concept"],
                        document_id=q.document_id,
                        page=row["page"],
                        attempt_id=a.id,
                    ),
                )
    difficult = (
        select(Review.card_id)
        .where(Review.rating == "Again")
        .group_by(Review.card_id)
        .having(count(Review.id) >= 2)
    )
    for c in db.scalars(select(Card).where(Card.id.in_(difficult))):
        weak[c.id] = dict(label=c.front, document_id=c.document_id, page=c.page)
    return dict(
        documents=total(Document.id),
        pages=db.scalar(select(func.sum(Document.pages_count))) or 0,
        studied=total(DocumentPage.studied_at),
        due=total(Card.id, Card.next_due_at <= utcnow()),
        reviews=total(Review.id),
        answered=answered,
        scores=scores[:10],
        weak=list(weak.values())[:20],
    )


class FocusSession(BaseModel):
    id: UUID
    seconds: int = Field(strict=True, ge=1, le=31536000)


@router.get("/stats/focus")
def focus_log(db: DB):
    log = db.get(Setting, "focus")
    return log.value_json if log else {"seconds": 0, "recent": []}


@router.post("/stats/focus")
def finish_session(body: FocusSession, db: DB):
    # Serialize read/modify/write across tabs. Retries reuse a browser-generated session ID.
    db.execute(text("BEGIN IMMEDIATE"))
    log = focus_log(db)
    if any(entry["id"] == str(body.id) for entry in log["recent"]):
        return log
    entry = {**body.model_dump(mode="json"), "ended": utcnow().isoformat()}
    data = dict(seconds=log["seconds"] + body.seconds, recent=[entry, *log["recent"][:29]])
    db.merge(Setting(key="focus", value_json=data))
    db.commit()
    return data
