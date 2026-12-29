"""Deleted accounts and what the services report about them (OPEN-09). Only adds tables.

Revision: 0006
Revises: 0005
"""
import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None

SCHEMA = "identity_svc"


def upgrade() -> None:
    op.create_table(
        "deletions",
        sa.Column("event_id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Uuid(), nullable=False),
        sa.Column("delete_time", sa.DateTime(timezone=True), nullable=False),
        sa.Column("erase_due_time", sa.DateTime(timezone=True), nullable=False),
        sa.Column("complete_time", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("erase_due_time > delete_time", name=op.f("ck_deletions_due_later")),
        sa.ForeignKeyConstraint(["account_id"], [f"{SCHEMA}.accounts.id"], name=op.f("fk_deletions_account_id_accounts"),
                                ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("event_id", name=op.f("pk_deletions")),
        sa.UniqueConstraint("account_id", name=op.f("uq_deletions_account_id")),
        schema=SCHEMA,
    )
    op.create_table(
        "erasure_reports",
        sa.Column("event_id", sa.Uuid(), nullable=False),
        sa.Column("service", sa.Text(), nullable=False),
        sa.Column("outcome", sa.Text(), nullable=False),
        sa.Column("erase_time", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("outcome IN ('ERASED', 'PSEUDONYMIZED')", name=op.f("ck_erasure_reports_outcome")),
        sa.ForeignKeyConstraint(["event_id"], [f"{SCHEMA}.deletions.event_id"],
                                name=op.f("fk_erasure_reports_event_id_deletions"), ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("event_id", "service", name=op.f("pk_erasure_reports")),
        schema=SCHEMA,
    )


def downgrade() -> None:
    op.drop_table("erasure_reports", schema=SCHEMA)
    op.drop_table("deletions", schema=SCHEMA)
