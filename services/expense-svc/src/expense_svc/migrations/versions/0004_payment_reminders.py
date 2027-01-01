"""When somebody last reminded another person of a debt (CU-263).

Only adds a table, so the version of the service from before still works with it.

Revision: 0004
Revises: 0003
"""
import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None

SCHEMA = "expense_svc"


def upgrade() -> None:
    op.create_table(
        "payment_reminder",
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("creditor_account_id", sa.Text(), nullable=False),
        sa.Column("debtor_account_id", sa.Text(), nullable=False),
        sa.Column("remind_time", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("creditor_account_id <> '' AND debtor_account_id <> ''", name=op.f("ck_payment_reminder_accounts_not_empty")),
        sa.CheckConstraint("creditor_account_id <> debtor_account_id", name=op.f("ck_payment_reminder_two_people")),
        sa.ForeignKeyConstraint(["group_id"], [f"{SCHEMA}.ledger.group_id"], name=op.f("fk_payment_reminder_group_id_ledger")),
        sa.PrimaryKeyConstraint("group_id", "creditor_account_id", "debtor_account_id", name=op.f("pk_payment_reminder")),
        schema=SCHEMA,
    )


def downgrade() -> None:
    op.drop_table("payment_reminder", schema=SCHEMA)
