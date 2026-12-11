"""Source-backed quizzes and immutable question sets."""

import sqlalchemy as sa

from alembic import op

revision = "0005"
down_revision = "0004"


def base():
    return (
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )


def upgrade():
    op.create_table(
        "quizzes",
        *base(),
        sa.Column(
            "subject_id",
            sa.String(36),
            sa.ForeignKey("subjects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("document_id", sa.String(36), sa.ForeignKey("documents.id", ondelete="SET NULL")),
        sa.Column("title", sa.String(), nullable=False),
        sa.Column("config", sa.JSON(), nullable=False),
        sa.Column("questions", sa.JSON(), nullable=False),
    )
    op.create_table(
        "attempts",
        *base(),
        sa.Column(
            "quiz_id",
            sa.String(36),
            sa.ForeignKey("quizzes.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("indices", sa.JSON(), nullable=False),
        sa.Column("results", sa.JSON()),
        sa.Column("submitted_at", sa.DateTime()),
    )
    op.create_index("ix_attempts_quiz_id", "attempts", ["quiz_id"])


def downgrade():
    op.drop_table("attempts")
    op.drop_table("quizzes")
