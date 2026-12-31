"""Answers, reactions, edited messages and photos in the conversation (CU-241 to CU-244).

Only adds, and allows an empty text beside a photo, so the version of the service from before still works with it.

Revision: 0013
Revises: 0012
"""
import sqlalchemy as sa
from alembic import op

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None

SCHEMA = "group_svc"
TIMESTAMP = sa.DateTime(timezone=True)


def upgrade() -> None:
    op.add_column("chat_messages", sa.Column("reply_to", sa.Uuid(), nullable=True), schema=SCHEMA)
    op.add_column("chat_messages", sa.Column("photo_id", sa.Uuid(), nullable=True), schema=SCHEMA)
    op.add_column("chat_messages", sa.Column("edit_time", TIMESTAMP, nullable=True), schema=SCHEMA)
    op.create_foreign_key(op.f("fk_chat_messages_reply_to_chat_messages"), "chat_messages", "chat_messages",
                          ["reply_to"], ["message_id"], source_schema=SCHEMA, referent_schema=SCHEMA)
    op.drop_constraint(op.f("ck_chat_messages_text_length"), "chat_messages", schema=SCHEMA, type_="check")
    op.create_check_constraint(op.f("ck_chat_messages_text_length"), "chat_messages",
                               "char_length(text) <= 2000 AND (text <> '' OR photo_id IS NOT NULL)", schema=SCHEMA)
    op.create_table(
        "chat_reactions",
        sa.Column("message_id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Text(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("create_time", TIMESTAMP, server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("kind IN ('THUMBS_UP', 'HEART', 'LAUGH', 'SURPRISED', 'SAD', 'THANKS')",
                           name=op.f("ck_chat_reactions_kind_known")),
        sa.ForeignKeyConstraint(["message_id"], [f"{SCHEMA}.chat_messages.message_id"],
                                name=op.f("fk_chat_reactions_message_id_chat_messages")),
        sa.PrimaryKeyConstraint("message_id", "account_id", name=op.f("pk_chat_reactions")),
        schema=SCHEMA,
    )
    op.create_index(op.f("ix_chat_reactions_account_id"), "chat_reactions", ["account_id"], schema=SCHEMA)


def downgrade() -> None:
    op.drop_table("chat_reactions", schema=SCHEMA)
    # Without its photo a message has nothing left. The version from before shows it as deleted.
    op.execute(f"UPDATE {SCHEMA}.chat_messages SET text = NULL WHERE text = ''")  # noqa: S608 - a constant
    op.drop_constraint(op.f("ck_chat_messages_text_length"), "chat_messages", schema=SCHEMA, type_="check")
    op.create_check_constraint(op.f("ck_chat_messages_text_length"), "chat_messages",
                               "char_length(text) BETWEEN 1 AND 2000", schema=SCHEMA)
    op.drop_constraint(op.f("fk_chat_messages_reply_to_chat_messages"), "chat_messages", schema=SCHEMA, type_="foreignkey")
    for column in ("edit_time", "photo_id", "reply_to"):
        op.drop_column("chat_messages", column, schema=SCHEMA)
