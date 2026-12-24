"""Events, answers, calls to start, timed jobs and idempotency keys (CU-095).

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

SCHEMA = "event_svc"
TIMESTAMP = sa.DateTime(timezone=True)


def upgrade() -> None:
    op.create_table(
        "event",
        sa.Column("event_id", sa.Uuid(), nullable=False),
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("creator_account_id", sa.Text(), nullable=True),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), server_default="", nullable=False),
        sa.Column("place_name", sa.Text(), server_default="", nullable=False),
        sa.Column("place_address", sa.Text(), server_default="", nullable=False),
        sa.Column("latitude", sa.Double(), nullable=True),
        sa.Column("longitude", sa.Double(), nullable=True),
        sa.Column("start_time", TIMESTAMP, nullable=False),
        sa.Column("end_time", TIMESTAMP, nullable=True),
        sa.Column("time_zone", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), server_default="SCHEDULED", nullable=False),
        sa.Column("start_action", sa.Text(), nullable=False),
        sa.Column("call_kind", sa.Text(), nullable=True),
        sa.Column("reminder_minutes", postgresql.ARRAY(sa.Integer()), server_default=sa.text("'{}'"), nullable=False),
        sa.Column("known_account_ids", postgresql.ARRAY(sa.Text()), server_default=sa.text("'{}'"), nullable=False),
        sa.Column("version", sa.BigInteger(), server_default="1", nullable=False),
        sa.Column("create_time", TIMESTAMP, server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("creator_account_id <> ''", name=op.f("ck_event_creator_not_empty")),
        sa.CheckConstraint("char_length(title) BETWEEN 1 AND 200", name=op.f("ck_event_title_length")),
        sa.CheckConstraint("char_length(description) <= 4000", name=op.f("ck_event_description_length")),
        sa.CheckConstraint("char_length(place_name) <= 200", name=op.f("ck_event_place_name_length")),
        sa.CheckConstraint("char_length(place_address) <= 500", name=op.f("ck_event_place_address_length")),
        sa.CheckConstraint("(latitude IS NULL) = (longitude IS NULL)", name=op.f("ck_event_coordinates_together")),
        sa.CheckConstraint("latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180", name=op.f("ck_event_coordinates_on_earth")),
        sa.CheckConstraint("end_time > start_time", name=op.f("ck_event_ends_after_start")),
        sa.CheckConstraint("time_zone <> ''", name=op.f("ck_event_time_zone_not_empty")),
        sa.CheckConstraint("status IN ('SCHEDULED', 'STARTED', 'CANCELLED')", name=op.f("ck_event_status_known")),
        sa.CheckConstraint("start_action IN ('NOTIFY', 'CALL')", name=op.f("ck_event_start_action_known")),
        sa.CheckConstraint("call_kind IN ('AUDIO', 'VIDEO')", name=op.f("ck_event_call_kind_known")),
        sa.CheckConstraint("(start_action = 'CALL') = (call_kind IS NOT NULL)", name=op.f("ck_event_call_has_kind")),
        sa.CheckConstraint("cardinality(reminder_minutes) <= 5", name=op.f("ck_event_reminder_count")),
        sa.CheckConstraint("1 <= ALL (reminder_minutes) AND 40320 >= ALL (reminder_minutes)", name=op.f("ck_event_reminder_range")),
        sa.CheckConstraint("version > 0", name=op.f("ck_event_version_positive")),
        sa.PrimaryKeyConstraint("event_id", name=op.f("pk_event")),
        schema=SCHEMA,
    )
    op.create_index(op.f("ix_event_group_id_start_time_event_id"), "event", ["group_id", "start_time", "event_id"], schema=SCHEMA)
    op.create_index(op.f("ix_event_creator_account_id"), "event", ["creator_account_id"], schema=SCHEMA)
    op.create_table(
        "rsvp",
        sa.Column("event_id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Text(), nullable=False),
        sa.Column("answer", sa.Text(), nullable=False),
        sa.Column("answer_time", TIMESTAMP, nullable=False),
        sa.CheckConstraint("account_id <> ''", name=op.f("ck_rsvp_account_not_empty")),
        sa.CheckConstraint("answer IN ('YES', 'NO', 'MAYBE')", name=op.f("ck_rsvp_answer_known")),
        sa.ForeignKeyConstraint(["event_id"], [f"{SCHEMA}.event.event_id"], name=op.f("fk_rsvp_event_id_event")),
        sa.PrimaryKeyConstraint("event_id", "account_id", name=op.f("pk_rsvp")),
        schema=SCHEMA,
    )
    op.create_index(op.f("ix_rsvp_account_id"), "rsvp", ["account_id"], schema=SCHEMA)
    op.create_table(
        "event_call",
        sa.Column("trigger_id", sa.Uuid(), nullable=False),
        sa.Column("event_id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Text(), nullable=False),
        sa.Column("call_kind", sa.Text(), nullable=False),
        sa.Column("expire_time", TIMESTAMP, nullable=False),
        sa.Column("call_id", sa.Text(), nullable=True),
        sa.Column("create_time", TIMESTAMP, server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("account_id <> ''", name=op.f("ck_event_call_account_not_empty")),
        sa.CheckConstraint("call_kind IN ('AUDIO', 'VIDEO')", name=op.f("ck_event_call_call_kind_known")),
        sa.CheckConstraint("call_id <> ''", name=op.f("ck_event_call_call_id_not_empty")),
        sa.ForeignKeyConstraint(["event_id"], [f"{SCHEMA}.event.event_id"], name=op.f("fk_event_call_event_id_event")),
        sa.PrimaryKeyConstraint("trigger_id", name=op.f("pk_event_call")),
        schema=SCHEMA,
    )
    op.create_index(op.f("ix_event_call_event_id"), "event_call", ["event_id"], schema=SCHEMA)
    op.create_index(op.f("ix_event_call_account_id"), "event_call", ["account_id"], schema=SCHEMA)
    op.create_table(
        "job",
        sa.Column("job_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("key", sa.Text(), nullable=False),
        sa.Column("payload", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("due_time", TIMESTAMP, nullable=False),
        sa.Column("next_attempt_time", TIMESTAMP, nullable=False),
        sa.Column("attempts", sa.Integer(), server_default="0", nullable=False),
        sa.Column("create_time", TIMESTAMP, server_default=sa.text("now()"), nullable=False),
        sa.Column("finish_time", TIMESTAMP, nullable=True),
        sa.PrimaryKeyConstraint("job_id", name=op.f("pk_job")),
        sa.UniqueConstraint("name", "key", name=op.f("uq_job_name_key")),
        schema=SCHEMA,
    )
    op.create_index(op.f("ix_job_next_attempt_time"), "job", ["next_attempt_time"], schema=SCHEMA,
                    postgresql_where=sa.text("finish_time IS NULL"))
    op.create_table(
        "idempotency_key",
        sa.Column("account_id", sa.Text(), nullable=False),
        sa.Column("operation", sa.Text(), nullable=False),
        sa.Column("group_id", sa.Text(), nullable=False),
        sa.Column("key", sa.Text(), nullable=False),
        sa.Column("request_hash", sa.LargeBinary(), nullable=False),
        sa.Column("response", sa.LargeBinary(), nullable=False),
        sa.Column("create_time", TIMESTAMP, server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("account_id", "operation", "group_id", "key", name=op.f("pk_idempotency_key")),
        schema=SCHEMA,
    )
    op.create_index(op.f("ix_idempotency_key_create_time"), "idempotency_key", ["create_time"], schema=SCHEMA)


def downgrade() -> None:
    op.drop_table("idempotency_key", schema=SCHEMA)
    op.drop_table("job", schema=SCHEMA)
    op.drop_table("event_call", schema=SCHEMA)
    op.drop_table("rsvp", schema=SCHEMA)
    op.drop_table("event", schema=SCHEMA)
