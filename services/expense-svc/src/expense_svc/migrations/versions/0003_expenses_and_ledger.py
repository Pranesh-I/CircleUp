"""Expenses, shares, settlements, the minor-unit ledger and idempotency keys (CU-085).

Revision: 0003
Revises: 0002
"""
import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

SCHEMA = "expense_svc"
TIMESTAMP = sa.DateTime(timezone=True)


def upgrade() -> None:
    op.create_table(
        "ledger",
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("currency_code", sa.Text(), nullable=False),
        sa.Column("create_time", TIMESTAMP, server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("currency_code ~ '^[A-Z]{3}$'", name=op.f("ck_ledger_currency_code_form")),
        sa.PrimaryKeyConstraint("group_id", name=op.f("pk_ledger")),
        schema=SCHEMA,
    )
    op.create_table(
        "expense",
        sa.Column("expense_id", sa.Uuid(), nullable=False),
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("payer_account_id", sa.Text(), nullable=False),
        sa.Column("amount_minor", sa.BigInteger(), nullable=False),
        sa.Column("split_method", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), server_default="ACTIVE", nullable=False),
        sa.Column("creator_account_id", sa.Text(), nullable=False),
        sa.Column("expense_time", TIMESTAMP, nullable=False),
        sa.Column("create_time", TIMESTAMP, server_default=sa.text("now()"), nullable=False),
        sa.Column("version", sa.BigInteger(), server_default="1", nullable=False),
        sa.CheckConstraint("amount_minor BETWEEN 1 AND 1000000000000", name=op.f("ck_expense_amount_in_range")),
        sa.CheckConstraint("split_method IN ('EQUAL', 'EXACT', 'PERCENTAGE')", name=op.f("ck_expense_split_method_known")),
        sa.CheckConstraint("status IN ('ACTIVE', 'VOIDED')", name=op.f("ck_expense_status_known")),
        sa.CheckConstraint("payer_account_id <> '' AND creator_account_id <> ''", name=op.f("ck_expense_accounts_not_empty")),
        sa.CheckConstraint("char_length(description) BETWEEN 1 AND 200", name=op.f("ck_expense_description_length")),
        sa.CheckConstraint("version > 0", name=op.f("ck_expense_version_positive")),
        sa.ForeignKeyConstraint(["group_id"], [f"{SCHEMA}.ledger.group_id"], name=op.f("fk_expense_group_id_ledger")),
        sa.PrimaryKeyConstraint("expense_id", name=op.f("pk_expense")),
        schema=SCHEMA,
    )
    op.create_index(op.f("ix_expense_group_id_create_time_expense_id"), "expense", ["group_id", "create_time", "expense_id"], schema=SCHEMA)
    op.create_table(
        "expense_share",
        sa.Column("expense_id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Text(), nullable=False),
        sa.Column("amount_minor", sa.BigInteger(), nullable=False),
        sa.Column("basis_points", sa.Integer(), nullable=True),
        sa.CheckConstraint("account_id <> ''", name=op.f("ck_expense_share_account_not_empty")),
        sa.CheckConstraint("amount_minor >= 0", name=op.f("ck_expense_share_amount_not_negative")),
        sa.CheckConstraint("basis_points BETWEEN 0 AND 10000", name=op.f("ck_expense_share_basis_points_in_range")),
        sa.ForeignKeyConstraint(["expense_id"], [f"{SCHEMA}.expense.expense_id"], name=op.f("fk_expense_share_expense_id_expense")),
        sa.PrimaryKeyConstraint("expense_id", "account_id", name=op.f("pk_expense_share")),
        schema=SCHEMA,
    )
    op.create_table(
        "settlement",
        sa.Column("settlement_id", sa.Uuid(), nullable=False),
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("payer_account_id", sa.Text(), nullable=False),
        sa.Column("payee_account_id", sa.Text(), nullable=False),
        sa.Column("amount_minor", sa.BigInteger(), nullable=False),
        sa.Column("status", sa.Text(), server_default="PROPOSED", nullable=False),
        sa.Column("proposer_account_id", sa.Text(), nullable=False),
        sa.Column("create_time", TIMESTAMP, server_default=sa.text("now()"), nullable=False),
        sa.Column("decide_time", TIMESTAMP, nullable=True),
        sa.CheckConstraint("amount_minor > 0", name=op.f("ck_settlement_amount_positive")),
        sa.CheckConstraint("status IN ('PROPOSED', 'CONFIRMED', 'REJECTED', 'CANCELLED')", name=op.f("ck_settlement_status_known")),
        sa.CheckConstraint("(status = 'PROPOSED') = (decide_time IS NULL)", name=op.f("ck_settlement_decided_has_time")),
        sa.CheckConstraint("payer_account_id <> '' AND payee_account_id <> ''", name=op.f("ck_settlement_accounts_not_empty")),
        sa.CheckConstraint("payer_account_id <> payee_account_id", name=op.f("ck_settlement_two_people")),
        sa.CheckConstraint("proposer_account_id IN (payer_account_id, payee_account_id)", name=op.f("ck_settlement_proposer_takes_part")),
        sa.ForeignKeyConstraint(["group_id"], [f"{SCHEMA}.ledger.group_id"], name=op.f("fk_settlement_group_id_ledger")),
        sa.PrimaryKeyConstraint("settlement_id", name=op.f("pk_settlement")),
        schema=SCHEMA,
    )
    op.create_index(op.f("ix_settlement_group_id_create_time_settlement_id"), "settlement", ["group_id", "create_time", "settlement_id"], schema=SCHEMA)
    op.create_table(
        "ledger_entry",
        sa.Column("entry_id", sa.BigInteger(), sa.Identity(always=True), nullable=False),
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("debtor_account_id", sa.Text(), nullable=False),
        sa.Column("creditor_account_id", sa.Text(), nullable=False),
        sa.Column("amount_minor", sa.BigInteger(), nullable=False),
        sa.Column("expense_id", sa.Uuid(), nullable=True),
        sa.Column("expense_version", sa.BigInteger(), nullable=True),
        sa.Column("reversal", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("settlement_id", sa.Uuid(), nullable=True),
        sa.Column("create_time", TIMESTAMP, server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("amount_minor > 0", name=op.f("ck_ledger_entry_amount_positive")),
        sa.CheckConstraint("debtor_account_id <> creditor_account_id", name=op.f("ck_ledger_entry_two_people")),
        sa.CheckConstraint("num_nonnulls(expense_id, settlement_id) = 1", name=op.f("ck_ledger_entry_one_cause")),
        sa.CheckConstraint("(expense_id IS NULL) = (expense_version IS NULL)", name=op.f("ck_ledger_entry_expense_has_version")),
        sa.ForeignKeyConstraint(["group_id"], [f"{SCHEMA}.ledger.group_id"], name=op.f("fk_ledger_entry_group_id_ledger")),
        sa.ForeignKeyConstraint(["expense_id"], [f"{SCHEMA}.expense.expense_id"], name=op.f("fk_ledger_entry_expense_id_expense")),
        sa.ForeignKeyConstraint(["settlement_id"], [f"{SCHEMA}.settlement.settlement_id"], name=op.f("fk_ledger_entry_settlement_id_settlement")),
        sa.PrimaryKeyConstraint("entry_id", name=op.f("pk_ledger_entry")),
        sa.UniqueConstraint("expense_id", "expense_version", "reversal", "debtor_account_id", "creditor_account_id", name=op.f("uq_ledger_entry_expense")),
        sa.UniqueConstraint("settlement_id", name=op.f("uq_ledger_entry_settlement_id")),
        schema=SCHEMA,
    )
    for column in ("group_id", "debtor_account_id", "creditor_account_id"):
        op.create_index(op.f(f"ix_ledger_entry_{column}"), "ledger_entry", [column], schema=SCHEMA)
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
    op.drop_table("ledger_entry", schema=SCHEMA)
    op.drop_table("settlement", schema=SCHEMA)
    op.drop_table("expense_share", schema=SCHEMA)
    op.drop_table("expense", schema=SCHEMA)
    op.drop_table("ledger", schema=SCHEMA)
