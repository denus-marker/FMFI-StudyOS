from datetime import datetime

from sqlalchemy import JSON, ForeignKey, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, UTCDateTime, utcnow
from app.models.practice import Record


class Card(Record, Base):
    __tablename__ = "flashcards"
    subject_id: Mapped[str] = mapped_column(ForeignKey("subjects.id", ondelete="CASCADE"))
    document_id: Mapped[str | None] = mapped_column(ForeignKey("documents.id", ondelete="SET NULL"))
    page: Mapped[int | None]
    quote: Mapped[str | None] = mapped_column(Text)
    front: Mapped[str] = mapped_column(Text)
    back: Mapped[str] = mapped_column(Text)
    tags: Mapped[list] = mapped_column(JSON, default=list)
    interval: Mapped[int] = mapped_column(default=0)
    next_due_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)


class Review(Record, Base):
    __tablename__ = "reviews"
    card_id: Mapped[str] = mapped_column(
        ForeignKey("flashcards.id", ondelete="CASCADE"), index=True
    )
    rating: Mapped[str]
    interval: Mapped[int]
    due_at: Mapped[datetime] = mapped_column(UTCDateTime)
