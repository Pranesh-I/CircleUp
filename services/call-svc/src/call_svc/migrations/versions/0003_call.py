"""Calls, participants, seats, applied webhooks and timed jobs (CU-101).

Revision: 0003
Revises: 0002
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

SCHEMA = "call_svc"
OPEN = sa.text("end_time IS NULL")
UNCUT = sa.text("cut_time IS NULL")
NOW = sa.text("now()")
YES, NO = sa.text("true"), sa.text("false")


def time(name: str, *, nullable: bool = False, server_default: sa.TextClause | None = None) -> sa.Column:
    return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable, server_default=server_default)


def words(name: str, *, nullable: bool = False, server_default: str | None = None) -> sa.Column:
    return sa.Column(name, sa.Text(), nullable=nullable, server_default=server_default)


def of_call(table: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(["call_id"], [f"{SCHEMA}.call.call_id"], ondelete="CASCADE",
                                   name=op.f(f"fk_{table}_call_id_call"))


def upgrade() -> None:
    op.create_table(
        "call",
        sa.Column("call_id", sa.Uuid(), nullable=False),
        sa.Column("group_id", sa.Uuid(), nullable=False),
        words("initiator_account_id"), words("kind"), words("status", server_default="RINGING"),
        words("event_id", nullable=True),
        sa.Column("maximum_participants", sa.SmallInteger(), nullable=False),
        sa.Column("rules_revision", sa.BigInteger(), nullable=False),
        time("start_time"), time("ring_until"), time("end_deadline"), time("end_time", nullable=True),
        words("end_reason", nullable=True),
        sa.Column("room_open", sa.Boolean(), server_default=NO, nullable=False),
        sa.CheckConstraint("kind IN ('AUDIO', 'VIDEO')", name=op.f("ck_call_kind")),
        sa.CheckConstraint("status IN ('RINGING', 'ACTIVE', 'ENDED')", name=op.f("ck_call_status")),
        sa.CheckConstraint("(status = 'ENDED') = (end_time IS NOT NULL)", name=op.f("ck_call_end_time")),
        sa.CheckConstraint("maximum_participants BETWEEN 1 AND 8", name=op.f("ck_call_maximum_participants")),
        sa.CheckConstraint("end_deadline > start_time AND end_deadline <= start_time + interval '3600 seconds'",
                           name=op.f("ck_call_duration")),
        sa.PrimaryKeyConstraint("call_id", name=op.f("pk_call")),
        schema=SCHEMA,
    )
    op.create_index("uq_call_open_group_id", "call", ["group_id"], unique=True, schema=SCHEMA, postgresql_where=OPEN)
    op.create_index("ix_call_group_id_start_time", "call", ["group_id", "start_time", "call_id"], schema=SCHEMA)
    op.create_index("ix_call_room_open", "call", ["call_id"], schema=SCHEMA, postgresql_where=sa.text("room_open"))
    op.create_table(
        "call_trigger",
        sa.Column("group_id", sa.Uuid(), nullable=False),
        words("event_id"), words("trigger_id"),
        sa.Column("call_id", sa.Uuid(), nullable=False),
        of_call("call_trigger"),
        sa.PrimaryKeyConstraint("group_id", "event_id", "trigger_id", name=op.f("pk_call_trigger")),
        schema=SCHEMA,
    )
    op.create_table(
        "call_participant",
        sa.Column("call_id", sa.Uuid(), nullable=False),
        words("account_id"), words("status"),
        sa.Column("audio_muted", sa.Boolean(), server_default=YES, nullable=False),
        sa.Column("video_muted", sa.Boolean(), server_default=YES, nullable=False),
        time("join_time", nullable=True),
        sa.CheckConstraint("status IN ('RINGING', 'JOINED', 'DECLINED', 'LEFT', 'REMOVED')",
                           name=op.f("ck_call_participant_status")),
        of_call("call_participant"),
        sa.PrimaryKeyConstraint("call_id", "account_id", name=op.f("pk_call_participant")),
        schema=SCHEMA,
    )
    op.create_table(
        "call_seat",
        sa.Column("seat_id", sa.Uuid(), nullable=False),
        sa.Column("call_id", sa.Uuid(), nullable=False),
        words("account_id"),
        sa.Column("number", sa.SmallInteger(), nullable=False),
        time("reserve_time"), time("connect_deadline"), time("connect_time", nullable=True),
        time("absent_since", nullable=True), time("lease_until"), time("end_time", nullable=True),
        words("end_reason", nullable=True), time("cut_time", nullable=True),
        sa.CheckConstraint("number BETWEEN 1 AND 8", name=op.f("ck_call_seat_number")),
        sa.CheckConstraint("cut_time IS NULL OR end_time IS NOT NULL", name=op.f("ck_call_seat_cut_time")),
        of_call("call_seat"),
        sa.PrimaryKeyConstraint("seat_id", name=op.f("pk_call_seat")),
        schema=SCHEMA,
    )
    op.create_index("uq_call_seat_number", "call_seat", ["call_id", "number"], unique=True, schema=SCHEMA,
                    postgresql_where=UNCUT)
    op.create_index("uq_call_seat_open_account_id", "call_seat", ["call_id", "account_id"], unique=True, schema=SCHEMA,
                    postgresql_where=OPEN)
    op.create_index("ix_call_seat_uncut", "call_seat", ["seat_id"], schema=SCHEMA, postgresql_where=UNCUT)
    op.create_table(
        "provider_event",
        words("event_id"), time("receive_time", server_default=NOW),
        sa.PrimaryKeyConstraint("event_id", name=op.f("pk_provider_event")),
        schema=SCHEMA,
    )
    op.create_index(op.f("ix_provider_event_receive_time"), "provider_event", ["receive_time"], schema=SCHEMA)
    op.create_table(
        "job",
        sa.Column("job_id", sa.Uuid(), nullable=False),
        words("name"), words("key"),
        sa.Column("payload", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        time("due_time"), time("next_attempt_time"),
        sa.Column("attempts", sa.Integer(), server_default="0", nullable=False),
        time("create_time", server_default=NOW), time("finish_time", nullable=True),
        sa.PrimaryKeyConstraint("job_id", name=op.f("pk_job")),
        sa.UniqueConstraint("name", "key", name=op.f("uq_job_name_key")),
        schema=SCHEMA,
    )
    op.create_index(op.f("ix_job_next_attempt_time"), "job", ["next_attempt_time"], schema=SCHEMA,
                    postgresql_where=sa.text("finish_time IS NULL"))


def downgrade() -> None:
    for table in ("job", "provider_event", "call_seat", "call_participant", "call_trigger", "call"):
        op.drop_table(table, schema=SCHEMA)
