"""SQLAlchemy models owned by expense-svc. Migrations are generated from this metadata."""
from __future__ import annotations

import datetime as dt
import enum
import uuid
from typing import TYPE_CHECKING

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Identity,
    Index,
    Integer,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from circleup_db import service_base
from circleup_db.idempotency import IdempotencyKeys
from circleup_events import Messaging

if TYPE_CHECKING:
    class Base(DeclarativeBase):
        pass
else:
    Base = service_base("expense_svc")
#: Outbox and inbox. Call ``messaging.publish(session, payload)`` inside a transaction.
messaging = Messaging(Base.metadata)
#: Results of CreateExpense and ProposeSettlement, stored in the transaction of the change.
idempotency = IdempotencyKeys(Base.metadata)

DESCRIPTION_LENGTH = 200
#: In minor units. Far above any real expense, and far below where sums of 64-bit numbers would overflow.
MAXIMUM_AMOUNT = 1_000_000_000_000
TIMESTAMP = DateTime(timezone=True)


class SplitMethod(enum.StrEnum):
    EQUAL = "EQUAL"
    EXACT = "EXACT"
    PERCENTAGE = "PERCENTAGE"


class ExpenseStatus(enum.StrEnum):
    ACTIVE = "ACTIVE"
    VOIDED = "VOIDED"


class SettlementStatus(enum.StrEnum):
    PROPOSED = "PROPOSED"
    CONFIRMED = "CONFIRMED"
    REJECTED = "REJECTED"
    CANCELLED = "CANCELLED"


def _one_of(column: str, values: type[enum.StrEnum]) -> str:
    return f"{column} IN ({', '.join(repr(v.value) for v in values)})"


class Ledger(Base):
    """A group's ledger. Lock this row before changing anything in it."""

    __tablename__ = "ledger"

    group_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    #: Fixed by the group's first expense.
    currency_code: Mapped[str] = mapped_column(Text)
    create_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP, server_default=func.now())

    __table_args__ = (CheckConstraint("currency_code ~ '^[A-Z]{3}$'", name="currency_code_form"),)


class Expense(Base):
    __tablename__ = "expense"

    expense_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    group_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("ledger.group_id"))
    description: Mapped[str] = mapped_column(Text)
    payer_account_id: Mapped[str] = mapped_column(Text)
    amount_minor: Mapped[int] = mapped_column(BigInteger)
    split_method: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, server_default=ExpenseStatus.ACTIVE.value)
    creator_account_id: Mapped[str] = mapped_column(Text)
    #: When the money was spent, as the creator says.
    expense_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP)
    create_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP, server_default=func.now())
    version: Mapped[int] = mapped_column(BigInteger, server_default="1")

    __table_args__ = (
        CheckConstraint(f"amount_minor BETWEEN 1 AND {MAXIMUM_AMOUNT}", name="amount_in_range"),
        CheckConstraint(_one_of("split_method", SplitMethod), name="split_method_known"),
        CheckConstraint(_one_of("status", ExpenseStatus), name="status_known"),
        CheckConstraint("payer_account_id <> '' AND creator_account_id <> ''", name="accounts_not_empty"),
        CheckConstraint(f"char_length(description) BETWEEN 1 AND {DESCRIPTION_LENGTH}", name="description_length"),
        CheckConstraint("version > 0", name="version_positive"),
        # A page, newest first; read backwards.
        Index(None, "group_id", "create_time", "expense_id"),
    )


class ExpenseShare(Base):
    """What one person bears of an expense, in its current version."""

    __tablename__ = "expense_share"

    expense_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("expense.expense_id"), primary_key=True)
    account_id: Mapped[str] = mapped_column(Text, primary_key=True)
    amount_minor: Mapped[int] = mapped_column(BigInteger)
    #: Only for a split by percentage.
    basis_points: Mapped[int | None] = mapped_column(Integer)

    __table_args__ = (
        CheckConstraint("account_id <> ''", name="account_not_empty"),
        CheckConstraint("amount_minor >= 0", name="amount_not_negative"),
        CheckConstraint("basis_points BETWEEN 0 AND 10000", name="basis_points_in_range"),
    )


class Settlement(Base):
    """A payment that two people say was made outside CircleUp. No money moves here."""

    __tablename__ = "settlement"

    settlement_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    group_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("ledger.group_id"))
    payer_account_id: Mapped[str] = mapped_column(Text)
    payee_account_id: Mapped[str] = mapped_column(Text)
    amount_minor: Mapped[int] = mapped_column(BigInteger)
    status: Mapped[str] = mapped_column(Text, server_default=SettlementStatus.PROPOSED.value)
    proposer_account_id: Mapped[str] = mapped_column(Text)
    create_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP, server_default=func.now())
    decide_time: Mapped[dt.datetime | None] = mapped_column(TIMESTAMP)

    __table_args__ = (
        CheckConstraint("amount_minor > 0", name="amount_positive"),
        CheckConstraint(_one_of("status", SettlementStatus), name="status_known"),
        CheckConstraint("(status = 'PROPOSED') = (decide_time IS NULL)", name="decided_has_time"),
        CheckConstraint("payer_account_id <> '' AND payee_account_id <> ''", name="accounts_not_empty"),
        CheckConstraint("payer_account_id <> payee_account_id", name="two_people"),
        CheckConstraint("proposer_account_id IN (payer_account_id, payee_account_id)", name="proposer_takes_part"),
        Index(None, "group_id", "create_time", "settlement_id"),
    )


class LedgerEntry(Base):
    """``debtor`` owes ``creditor`` this much more than before. Entries are only ever added.

    One row is both sides of the booking, so the ledger sums to zero by construction. A correction is an entry in
    the opposite direction.
    """

    __tablename__ = "ledger_entry"

    entry_id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    group_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("ledger.group_id"))
    debtor_account_id: Mapped[str] = mapped_column(Text)
    creditor_account_id: Mapped[str] = mapped_column(Text)
    amount_minor: Mapped[int] = mapped_column(BigInteger)
    #: The cause: a version of an expense, or a confirmed settlement.
    expense_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("expense.expense_id"))
    expense_version: Mapped[int | None] = mapped_column(BigInteger)
    #: True: takes back what an earlier version of the expense booked.
    reversal: Mapped[bool] = mapped_column(Boolean, server_default="false")
    settlement_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("settlement.settlement_id"))
    create_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP, server_default=func.now())

    __table_args__ = (
        CheckConstraint("amount_minor > 0", name="amount_positive"),
        CheckConstraint("debtor_account_id <> creditor_account_id", name="two_people"),
        CheckConstraint("num_nonnulls(expense_id, settlement_id) = 1", name="one_cause"),
        CheckConstraint("(expense_id IS NULL) = (expense_version IS NULL)", name="expense_has_version"),
        # Nothing is booked twice, whatever the code above does.
        UniqueConstraint("expense_id", "expense_version", "reversal", "debtor_account_id", "creditor_account_id",
                         name="uq_ledger_entry_expense"),
        UniqueConstraint("settlement_id"),
        Index(None, "group_id"),
        Index(None, "debtor_account_id"),
        Index(None, "creditor_account_id"),
    )


class PaymentReminder(Base):
    """When the creditor last reminded the debtor, so that nobody is asked all day long. Deleted with either account."""

    __tablename__ = "payment_reminder"

    group_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("ledger.group_id"), primary_key=True)
    creditor_account_id: Mapped[str] = mapped_column(Text, primary_key=True)
    debtor_account_id: Mapped[str] = mapped_column(Text, primary_key=True)
    remind_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP)

    __table_args__ = (
        CheckConstraint("creditor_account_id <> '' AND debtor_account_id <> ''", name="accounts_not_empty"),
        CheckConstraint("creditor_account_id <> debtor_account_id", name="two_people"),
    )
