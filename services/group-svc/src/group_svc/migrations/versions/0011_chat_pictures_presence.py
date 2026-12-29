"""The group's conversation, its pictures, and when somebody was last online (CU-195 to CU-197).

Only adds columns that may be empty and new tables, so the version of the service from before still works with it.

Revision: 0011
Revises: 0010
"""
import sqlalchemy as sa
from alembic import op

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None

SCHEMA = "group_svc"
TIMESTAMP = sa.DateTime(timezone=True)


def upgrade() -> None:
    op.add_column("groups", sa.Column("picture_photo_id", sa.Uuid(), nullable=True), schema=SCHEMA)
    op.add_column("groups", sa.Column("banner_photo_id", sa.Uuid(), nullable=True), schema=SCHEMA)
    op.create_table(
        "chat_messages",
        sa.Column("message_id", sa.Uuid(), nullable=False),
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Text(), nullable=False),
        sa.Column("text", sa.Text(), nullable=True),
        sa.Column("sequence", sa.BigInteger(), nullable=False),
        sa.Column("change", sa.BigInteger(), nullable=False),
        sa.Column("send_key", sa.Text(), nullable=False),
        sa.Column("create_time", TIMESTAMP, server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("char_length(text) BETWEEN 1 AND 2000", name=op.f("ck_chat_messages_text_length")),
        sa.CheckConstraint("sequence > 0 AND change >= sequence", name=op.f("ck_chat_messages_change_follows_sequence")),
        sa.ForeignKeyConstraint(["group_id"], [f"{SCHEMA}.groups.group_id"], name=op.f("fk_chat_messages_group_id_groups")),
        sa.PrimaryKeyConstraint("message_id", name=op.f("pk_chat_messages")),
        sa.UniqueConstraint("group_id", "sequence", name=op.f("uq_chat_messages_group_id_sequence")),
        sa.UniqueConstraint("group_id", "change", name=op.f("uq_chat_messages_group_id_change")),
        sa.UniqueConstraint("group_id", "account_id", "send_key", name=op.f("uq_chat_messages_group_id_account_id_send_key")),
        schema=SCHEMA,
    )
    op.create_index(op.f("ix_chat_messages_account_id_create_time"), "chat_messages", ["account_id", "create_time"],
                    schema=SCHEMA)
    op.create_table(
        "presence",
        sa.Column("account_id", sa.Text(), nullable=False),
        sa.Column("last_seen_time", TIMESTAMP, server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("account_id", name=op.f("pk_presence")),
        schema=SCHEMA,
    )


def downgrade() -> None:
    op.drop_table("presence", schema=SCHEMA)
    op.drop_table("chat_messages", schema=SCHEMA)
    op.drop_column("groups", "banner_photo_id", schema=SCHEMA)
    op.drop_column("groups", "picture_photo_id", schema=SCHEMA)
