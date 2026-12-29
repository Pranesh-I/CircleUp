"""What everybody has seen of a conversation, and whom they have blocked (CU-228, CU-229).

Only adds tables, so the version of the service from before still works with it.

Revision: 0012
Revises: 0011
"""
import sqlalchemy as sa
from alembic import op

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None

SCHEMA = "group_svc"
TIMESTAMP = sa.DateTime(timezone=True)


def upgrade() -> None:
    op.create_table(
        "chat_reads",
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Text(), nullable=False),
        sa.Column("read_sequence", sa.BigInteger(), server_default="0", nullable=False),
        sa.Column("notified_sequence", sa.BigInteger(), server_default="0", nullable=False),
        sa.CheckConstraint("read_sequence >= 0 AND notified_sequence >= 0", name=op.f("ck_chat_reads_not_negative")),
        sa.ForeignKeyConstraint(["group_id"], [f"{SCHEMA}.groups.group_id"], name=op.f("fk_chat_reads_group_id_groups")),
        sa.PrimaryKeyConstraint("group_id", "account_id", name=op.f("pk_chat_reads")),
        schema=SCHEMA,
    )
    op.create_index(op.f("ix_chat_reads_account_id"), "chat_reads", ["account_id"], schema=SCHEMA)
    # Nobody knows what was seen before today. Old messages do not become news.
    op.execute(f"""
        INSERT INTO {SCHEMA}.chat_reads (group_id, account_id, read_sequence)
        SELECT m.group_id, m.account_id, max(c.sequence)
        FROM {SCHEMA}.memberships m JOIN {SCHEMA}.chat_messages c ON c.group_id = m.group_id
        WHERE m.end_time IS NULL GROUP BY m.group_id, m.account_id
    """)  # noqa: S608 - a constant
    op.create_table(
        "blocks",
        sa.Column("account_id", sa.Text(), nullable=False),
        sa.Column("blocked_account_id", sa.Text(), nullable=False),
        sa.Column("create_time", TIMESTAMP, server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("account_id <> '' AND blocked_account_id <> '' AND account_id <> blocked_account_id",
                           name=op.f("ck_blocks_two_people")),
        sa.PrimaryKeyConstraint("account_id", "blocked_account_id", name=op.f("pk_blocks")),
        schema=SCHEMA,
    )
    op.create_index(op.f("ix_blocks_blocked_account_id"), "blocks", ["blocked_account_id"], schema=SCHEMA)


def downgrade() -> None:
    op.drop_table("blocks", schema=SCHEMA)
    op.drop_table("chat_reads", schema=SCHEMA)
