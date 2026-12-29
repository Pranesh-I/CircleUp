"""Notifications, direct messages, deliveries, devices, preferences and timed jobs (CU-091).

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

SCHEMA = "notification_svc"
TIMESTAMP = sa.DateTime(timezone=True)
JSON = postgresql.JSONB(astext_type=sa.Text())


def upgrade() -> None:
    op.create_table(
        "notification",
        sa.Column("notification_id", sa.Uuid(), nullable=False),
        sa.Column("deduplication_id", sa.Text(), nullable=False),
        sa.Column("account_id", sa.Text(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("data", JSON, nullable=False),
        sa.Column("group_id", sa.Uuid(), nullable=True),
        sa.Column("state", sa.Text(), server_default="ACCEPTED", nullable=False),
        sa.Column("create_time", TIMESTAMP, server_default=sa.text("now()"), nullable=False),
        sa.Column("expire_time", TIMESTAMP, nullable=True),
        sa.Column("deliver_time", TIMESTAMP, nullable=True),
        sa.Column("read", sa.Boolean(), server_default="false", nullable=False),
        sa.CheckConstraint("deduplication_id <> '' AND account_id <> '' AND kind <> ''", name=op.f("ck_notification_names_not_empty")),
        sa.CheckConstraint("state IN ('ACCEPTED', 'DELIVERED', 'SKIPPED', 'EXPIRED')", name=op.f("ck_notification_state_known")),
        sa.CheckConstraint("(state = 'DELIVERED') = (deliver_time IS NOT NULL)", name=op.f("ck_notification_delivered_has_time")),
        sa.PrimaryKeyConstraint("notification_id", name=op.f("pk_notification")),
        sa.UniqueConstraint("deduplication_id", "account_id", name=op.f("uq_notification_deduplication_id_account_id")),
        schema=SCHEMA,
    )
    op.create_index(op.f("ix_notification_account_id_deliver_time_notification_id"), "notification", ["account_id", "deliver_time", "notification_id"], schema=SCHEMA)
    op.create_table(
        "direct_message",
        sa.Column("message_id", sa.Uuid(), nullable=False),
        sa.Column("deduplication_id", sa.Text(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("channel", sa.Text(), nullable=False),
        sa.Column("address", sa.Text(), nullable=True),
        sa.Column("data", JSON, nullable=True),
        sa.Column("create_time", TIMESTAMP, server_default=sa.text("now()"), nullable=False),
        sa.Column("expire_time", TIMESTAMP, nullable=True),
        sa.CheckConstraint("deduplication_id <> '' AND kind <> ''", name=op.f("ck_direct_message_names_not_empty")),
        sa.CheckConstraint("channel IN ('EMAIL', 'SMS')", name=op.f("ck_direct_message_channel_known")),
        sa.CheckConstraint("(address IS NULL) = (data IS NULL)", name=op.f("ck_direct_message_erased_together")),
        sa.PrimaryKeyConstraint("message_id", name=op.f("pk_direct_message")),
        sa.UniqueConstraint("deduplication_id", name=op.f("uq_direct_message_deduplication_id")),
        schema=SCHEMA,
    )
    op.create_table(
        "delivery",
        sa.Column("delivery_id", sa.Uuid(), nullable=False),
        sa.Column("notification_id", sa.Uuid(), nullable=True),
        sa.Column("message_id", sa.Uuid(), nullable=True),
        sa.Column("channel", sa.Text(), nullable=False),
        sa.Column("device_id", sa.Uuid(), nullable=True),
        sa.Column("state", sa.Text(), server_default="PENDING", nullable=False),
        sa.Column("attempts", sa.Integer(), server_default="0", nullable=False),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("provider_reference", sa.Text(), nullable=True),
        sa.Column("create_time", TIMESTAMP, server_default=sa.text("now()"), nullable=False),
        sa.Column("attempt_time", TIMESTAMP, nullable=True),
        sa.Column("end_time", TIMESTAMP, nullable=True),
        sa.CheckConstraint("num_nonnulls(notification_id, message_id) = 1", name=op.f("ck_delivery_one_cause")),
        sa.CheckConstraint("channel IN ('PUSH', 'EMAIL', 'SMS')", name=op.f("ck_delivery_channel_known")),
        sa.CheckConstraint("(channel = 'PUSH') = (device_id IS NOT NULL)", name=op.f("ck_delivery_push_has_device")),
        sa.CheckConstraint("state IN ('PENDING', 'SENT', 'FAILED', 'SKIPPED', 'EXPIRED')", name=op.f("ck_delivery_state_known")),
        sa.CheckConstraint("(state = 'PENDING') = (end_time IS NULL)", name=op.f("ck_delivery_ended_has_time")),
        sa.CheckConstraint("attempts >= 0", name=op.f("ck_delivery_attempts_not_negative")),
        sa.ForeignKeyConstraint(["notification_id"], [f"{SCHEMA}.notification.notification_id"], name=op.f("fk_delivery_notification_id_notification")),
        sa.ForeignKeyConstraint(["message_id"], [f"{SCHEMA}.direct_message.message_id"], name=op.f("fk_delivery_message_id_direct_message")),
        sa.PrimaryKeyConstraint("delivery_id", name=op.f("pk_delivery")),
        sa.UniqueConstraint("notification_id", "message_id", "channel", "device_id", name=op.f("uq_delivery_target"), postgresql_nulls_not_distinct=True),
        schema=SCHEMA,
    )
    op.create_index(op.f("ix_delivery_message_id"), "delivery", ["message_id"], schema=SCHEMA)
    op.create_table(
        "device",
        sa.Column("device_id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Text(), nullable=False),
        sa.Column("platform", sa.Text(), nullable=False),
        sa.Column("push_token", sa.Text(), nullable=False),
        sa.Column("create_time", TIMESTAMP, server_default=sa.text("now()"), nullable=False),
        sa.Column("seen_time", TIMESTAMP, server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("account_id <> '' AND push_token <> ''", name=op.f("ck_device_names_not_empty")),
        sa.CheckConstraint("platform IN ('ANDROID', 'IOS', 'WEB')", name=op.f("ck_device_platform_known")),
        sa.PrimaryKeyConstraint("device_id", name=op.f("pk_device")),
        sa.UniqueConstraint("push_token", name=op.f("uq_device_push_token")),
        schema=SCHEMA,
    )
    op.create_index(op.f("ix_device_account_id"), "device", ["account_id"], schema=SCHEMA)
    op.create_table(
        "preferences",
        sa.Column("account_id", sa.Text(), nullable=False),
        sa.Column("push_enabled", sa.Boolean(), server_default="true", nullable=False),
        sa.Column("email_enabled", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("sms_enabled", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("muted_kinds", postgresql.ARRAY(sa.Text()), server_default="{}", nullable=False),
        sa.CheckConstraint("account_id <> ''", name=op.f("ck_preferences_account_not_empty")),
        sa.PrimaryKeyConstraint("account_id", name=op.f("pk_preferences")),
        schema=SCHEMA,
    )
    op.create_table(
        "job",
        sa.Column("job_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("key", sa.Text(), nullable=False),
        sa.Column("payload", JSON, nullable=False),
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


def downgrade() -> None:
    for table in ("job", "preferences", "device", "delivery", "direct_message", "notification"):
        op.drop_table(table, schema=SCHEMA)
