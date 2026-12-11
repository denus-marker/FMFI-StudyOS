from datetime import UTC, timedelta
from typing import Literal

from pydantic import BaseModel

from app.models.cards import Card
from app.services.practice import Evidence, Text
from app.services.time import BRATISLAVA

Rating = Literal["Again", "Hard", "Good", "Easy"]


class GeneratedCard(Evidence):
    front: Text
    back: Text


class Cards(BaseModel):
    items: list[GeneratedCard]


def save_cards(db, doc, items):
    for item in items:
        db.add(Card(subject_id=doc.subject_id, document_id=doc.id, **item))
    return {"count": len(items)}


def schedule(now, previous: int, rating: Rating):
    # Round half days up. Preserve local wall time across DST transitions.
    if not previous:
        days = {"Again": 1, "Hard": 3, "Good": 7, "Easy": 14}[rating]
    else:
        days = {
            "Again": 1,
            "Hard": max(2, (12 * previous + 5) // 10),
            "Good": max(3, previous * 2),
            "Easy": max(7, (5 * previous + 1) // 2),
        }[rating]
    return days, (now.astimezone(BRATISLAVA) + timedelta(days=days)).astimezone(UTC)
