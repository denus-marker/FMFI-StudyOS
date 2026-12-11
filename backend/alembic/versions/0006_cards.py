"""Local spaced repetition."""

import sqlalchemy as sa

from alembic import op

revision = "0006"
down_revision = "0005"


def base():
    return (
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("interval", sa.Integer(), nullable=False),
    )


def upgrade():
    op.create_table(
        "flashcards",
        *base(),
        sa.Column(
            "subject_id",
            sa.String(36),
            sa.ForeignKey("subjects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("document_id", sa.String(36), sa.ForeignKey("documents.id", ondelete="SET NULL")),
        sa.Column("page", sa.Integer()),
        sa.Column("quote", sa.Text()),
        sa.Column("front", sa.Text(), nullable=False),
        sa.Column("back", sa.Text(), nullable=False),
        sa.Column("tags", sa.JSON(), nullable=False),
        sa.Column("next_due_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_flashcards_next_due_at", "flashcards", ["next_due_at"])
    op.create_table(
        "reviews",
        *base(),
        sa.Column(
            "card_id",
            sa.String(36),
            sa.ForeignKey("flashcards.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("rating", sa.String(), nullable=False),
        sa.Column("due_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_reviews_card_id", "reviews", ["card_id"])


def downgrade():
    op.drop_table("reviews")
    op.drop_table("flashcards")
