"""Polls, their options and votes (CU-230).

Only adds tables, so the version of the service from before still works with it.

Revision: 0004
Revises: 0003
"""
import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None

SCHEMA = "event_svc"
TIMESTAMP = sa.DateTime(timezone=True)


def upgrade() -> None:
    op.create_table(
        "poll",
        sa.Column("poll_id", sa.Uuid(), nullable=False),
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("creator_account_id", sa.Text(), nullable=True),
        sa.Column("question", sa.Text(), nullable=False),
        sa.Column("close_time", TIMESTAMP, nullable=True),
        sa.Column("event_id", sa.Uuid(), nullable=True),
        sa.Column("create_time", TIMESTAMP, server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("creator_account_id <> ''", name=op.f("ck_poll_creator_not_empty")),
        sa.CheckConstraint("char_length(question) BETWEEN 1 AND 200", name=op.f("ck_poll_question_length")),
        sa.CheckConstraint("event_id IS NULL OR close_time IS NOT NULL", name=op.f("ck_poll_event_after_close")),
        sa.ForeignKeyConstraint(["event_id"], [f"{SCHEMA}.event.event_id"], name=op.f("fk_poll_event_id_event")),
        sa.PrimaryKeyConstraint("poll_id", name=op.f("pk_poll")),
        schema=SCHEMA,
    )
    op.create_index(op.f("ix_poll_group_id_create_time_poll_id"), "poll", ["group_id", "create_time", "poll_id"], schema=SCHEMA)
    op.create_index(op.f("ix_poll_creator_account_id"), "poll", ["creator_account_id"], schema=SCHEMA)
    op.create_table(
        "poll_option",
        sa.Column("option_id", sa.Uuid(), nullable=False),
        sa.Column("poll_id", sa.Uuid(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.CheckConstraint("char_length(text) BETWEEN 1 AND 100", name=op.f("ck_poll_option_text_length")),
        sa.ForeignKeyConstraint(["poll_id"], [f"{SCHEMA}.poll.poll_id"], name=op.f("fk_poll_option_poll_id_poll")),
        sa.PrimaryKeyConstraint("option_id", name=op.f("pk_poll_option")),
        sa.UniqueConstraint("poll_id", "option_id", name=op.f("uq_poll_option_poll_id_option_id")),
        sa.UniqueConstraint("poll_id", "position", name=op.f("uq_poll_option_poll_id_position")),
        schema=SCHEMA,
    )
    op.create_table(
        "poll_vote",
        sa.Column("poll_id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Text(), nullable=False),
        sa.Column("option_id", sa.Uuid(), nullable=False),
        sa.CheckConstraint("account_id <> ''", name=op.f("ck_poll_vote_account_not_empty")),
        sa.ForeignKeyConstraint(["poll_id", "option_id"], [f"{SCHEMA}.poll_option.poll_id", f"{SCHEMA}.poll_option.option_id"],
                                name=op.f("fk_poll_vote_poll_id_option_id_poll_option")),
        sa.PrimaryKeyConstraint("poll_id", "account_id", name=op.f("pk_poll_vote")),
        schema=SCHEMA,
    )
    op.create_index(op.f("ix_poll_vote_account_id"), "poll_vote", ["account_id"], schema=SCHEMA)


def downgrade() -> None:
    op.drop_table("poll_vote", schema=SCHEMA)
    op.drop_table("poll_option", schema=SCHEMA)
    op.drop_table("poll", schema=SCHEMA)
