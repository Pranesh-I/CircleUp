"""Expense's own database: expenses, settlements and the ledger that both write to.

Everything in a group's ledger changes under a lock on its ledger row, so simultaneous requests are decided one
after the other. The ledger holds who owes whom directly; every balance is a sum over it and is never stored.
"""
from __future__ import annotations

import datetime as dt
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from sqlalchemy import Select, and_, case, delete, func, or_, select, tuple_, union_all
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from circleup_grpc import FailedPrecondition

from .models import Expense, ExpenseShare, Ledger, LedgerEntry, PaymentReminder, Settlement, SettlementStatus

Position = tuple[dt.datetime, uuid.UUID]


@dataclass(frozen=True)
class Obligation:
    group_id: uuid.UUID
    currency_code: str
    counterparty: str
    #: Positive when the counterparty owes the caller.
    net_minor: int


def now() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


def parse_id(value: str) -> uuid.UUID | None:
    try:
        return uuid.UUID(value)
    except ValueError:
        return None


async def snapshot(session: AsyncSession) -> None:
    """Make every query of this session see the same moment. Call it first, and only to read."""
    await session.connection(execution_options={"isolation_level": "REPEATABLE READ"})


# --- Ledger -------------------------------------------------------------------------------------------


async def lock_ledger(session: AsyncSession, group_id: uuid.UUID) -> Ledger | None:
    """The group's ledger. Changes to it wait for each other until the transaction ends. None before its first expense."""
    return await session.scalar(select(Ledger).where(Ledger.group_id == group_id).with_for_update()
                                .execution_options(populate_existing=True))


async def open_ledger(session: AsyncSession, group_id: uuid.UUID, currency_code: str) -> Ledger:
    """The locked ledger, created with this currency if the group has none yet."""
    await session.execute(insert(Ledger).values(group_id=group_id, currency_code=currency_code).on_conflict_do_nothing())
    ledger = await lock_ledger(session, group_id)
    assert ledger is not None  # noqa: S101 - ledgers are never deleted
    if ledger.currency_code != currency_code:
        raise FailedPrecondition(f"This group keeps its expenses in {ledger.currency_code}", reason="CURRENCY_MISMATCH")
    return ledger


def book(session: AsyncSession, expense: Expense, shares: Mapping[str, int]) -> None:
    """Everybody owes the payer their share. The payer's own share is no debt."""
    _book(session, expense, shares, reversal=False)


def take_back(session: AsyncSession, expense: Expense, shares: Mapping[str, int], version: int) -> None:
    """The exact opposite of what ``book`` wrote for the expense as it is now, as part of its next ``version``."""
    _book(session, expense, shares, reversal=True, version=version)


def _book(session: AsyncSession, expense: Expense, shares: Mapping[str, int], *, reversal: bool,
          version: int | None = None) -> None:
    for account, amount in shares.items():
        if amount and account != expense.payer_account_id:
            debtor, creditor = account, expense.payer_account_id
            if reversal:
                debtor, creditor = creditor, debtor
            session.add(LedgerEntry(
                group_id=expense.group_id, debtor_account_id=debtor, creditor_account_id=creditor, amount_minor=amount,
                expense_id=expense.expense_id, expense_version=version or expense.version, reversal=reversal))


def pay(session: AsyncSession, settlement: Settlement) -> None:
    """A payment turns the debt around by its amount: the payee now owes the payer that much more."""
    session.add(LedgerEntry(
        group_id=settlement.group_id, debtor_account_id=settlement.payee_account_id,
        creditor_account_id=settlement.payer_account_id, amount_minor=settlement.amount_minor,
        settlement_id=settlement.settlement_id))


async def balances(session: AsyncSession, group_id: uuid.UUID) -> dict[str, int]:
    """What the group owes each account that has ever had an entry; negative if the account owes. Sums to zero."""
    sides = union_all(
        select(LedgerEntry.creditor_account_id.label("account"), LedgerEntry.amount_minor.label("delta"))
        .where(LedgerEntry.group_id == group_id),
        select(LedgerEntry.debtor_account_id, -LedgerEntry.amount_minor).where(LedgerEntry.group_id == group_id),
    ).subquery()
    rows = await session.execute(select(sides.c.account, func.sum(sides.c.delta)).group_by(sides.c.account))
    # PostgreSQL sums 64-bit numbers as an exact NUMERIC without a fraction.
    return {account: int(net) for account, net in rows}


async def direct_debt(session: AsyncSession, group_id: uuid.UUID, debtor: str, creditor: str) -> int:
    """What ``debtor`` owes ``creditor`` from what they shared and paid each other. Negative if it is the other way round."""
    entry = LedgerEntry
    total = await session.scalar(
        select(func.sum(case((entry.debtor_account_id == debtor, entry.amount_minor), else_=-entry.amount_minor)))
        .where(entry.group_id == group_id, or_(
            and_(entry.debtor_account_id == debtor, entry.creditor_account_id == creditor),
            and_(entry.debtor_account_id == creditor, entry.creditor_account_id == debtor))))
    return int(total or 0)


async def obligations(session: AsyncSession, account_id: str) -> list[Obligation]:
    """The account's direct debts and claims, in every group. Nothing about debts between others."""
    sides = union_all(
        select(LedgerEntry.group_id, LedgerEntry.debtor_account_id.label("other"), LedgerEntry.amount_minor.label("delta"))
        .where(LedgerEntry.creditor_account_id == account_id),
        select(LedgerEntry.group_id, LedgerEntry.creditor_account_id, -LedgerEntry.amount_minor)
        .where(LedgerEntry.debtor_account_id == account_id),
    ).subquery()
    net = func.sum(sides.c.delta)
    pairs = (select(sides.c.group_id, sides.c.other, net.label("net")).group_by(sides.c.group_id, sides.c.other)
             .having(net != 0)).subquery()
    rows = await session.execute(
        select(pairs.c.group_id, Ledger.currency_code, pairs.c.other, pairs.c.net)
        .join(Ledger, Ledger.group_id == pairs.c.group_id).order_by(pairs.c.group_id, pairs.c.other))
    return [Obligation(group, currency, counterparty, int(amount)) for group, currency, counterparty, amount in rows]


# --- Expenses -----------------------------------------------------------------------------------------


async def expense_in(session: AsyncSession, group_id: uuid.UUID | None, expense_id: uuid.UUID | None) -> Expense | None:
    if group_id is None or expense_id is None:
        return None
    return await session.scalar(select(Expense).where(Expense.expense_id == expense_id, Expense.group_id == group_id)
                                .execution_options(populate_existing=True))


async def shares_of(session: AsyncSession, expenses: Sequence[Expense]) -> dict[uuid.UUID, list[ExpenseShare]]:
    """The shares of each expense, in order of account ID."""
    found: dict[uuid.UUID, list[ExpenseShare]] = {e.expense_id: [] for e in expenses}
    if found:
        for share in await session.scalars(select(ExpenseShare).where(ExpenseShare.expense_id.in_(found))
                                           .execution_options(populate_existing=True)):
            found[share.expense_id].append(share)
    # Not ORDER BY: the database's collation may differ from the order that the split uses.
    return {key: sorted(shares, key=lambda s: s.account_id) for key, shares in found.items()}


async def replace_shares(session: AsyncSession, expense_id: uuid.UUID, shares: Sequence[ExpenseShare]) -> None:
    await session.execute(delete(ExpenseShare).where(ExpenseShare.expense_id == expense_id)
                          .execution_options(synchronize_session="fetch"))
    session.add_all(shares)


async def expense_page(session: AsyncSession, group_id: uuid.UUID, after: Position | None, limit: int,
                       spent_from: dt.datetime | None = None, spent_before: dt.datetime | None = None) -> list[Expense]:
    """Newest first."""
    query = select(Expense).where(Expense.group_id == group_id)
    if spent_from:
        query = query.where(Expense.expense_time >= spent_from)
    if spent_before:
        query = query.where(Expense.expense_time < spent_before)
    if after:
        query = query.where(tuple_(Expense.create_time, Expense.expense_id) < after)
    return list(await session.scalars(query.order_by(Expense.create_time.desc(), Expense.expense_id.desc()).limit(limit)))


# --- Settlements --------------------------------------------------------------------------------------


def _of(query: Select, account_id: str) -> Select:
    return query.where(or_(Settlement.payer_account_id == account_id, Settlement.payee_account_id == account_id))


async def own_settlement(session: AsyncSession, group_id: uuid.UUID | None, settlement_id: uuid.UUID | None,
                         account_id: str) -> Settlement | None:
    """A settlement that ``account_id`` takes part in. Anybody else is told that there is none."""
    if group_id is None or settlement_id is None:
        return None
    return await session.scalar(
        _of(select(Settlement).where(Settlement.settlement_id == settlement_id, Settlement.group_id == group_id), account_id)
        .execution_options(populate_existing=True))


async def proposed(session: AsyncSession, group_id: uuid.UUID, payer: str, payee: str) -> int:
    """How much of the debt is already in proposals that wait for an answer."""
    total = await session.scalar(select(func.sum(Settlement.amount_minor)).where(
        Settlement.group_id == group_id, Settlement.payer_account_id == payer, Settlement.payee_account_id == payee,
        Settlement.status == SettlementStatus.PROPOSED.value))
    return int(total or 0)


async def reminded_since(session: AsyncSession, creditor: str, since: dt.datetime) -> dict[tuple[uuid.UUID, str], dt.datetime]:
    """Whom the creditor has reminded after ``since``, by group and debtor."""
    rows = await session.scalars(select(PaymentReminder).where(
        PaymentReminder.creditor_account_id == creditor, PaymentReminder.remind_time > since))
    return {(r.group_id, r.debtor_account_id): r.remind_time for r in rows}


async def settlement_page(session: AsyncSession, group_id: uuid.UUID, after: Position | None, limit: int, *,
                          status: SettlementStatus | None, only_of: str | None) -> list[Settlement]:
    """Newest first. ``only_of``: only those that this account takes part in."""
    query = select(Settlement).where(Settlement.group_id == group_id)
    if status:
        query = query.where(Settlement.status == status.value)
    if only_of is not None:
        query = _of(query, only_of)
    if after:
        query = query.where(tuple_(Settlement.create_time, Settlement.settlement_id) < after)
    return list(await session.scalars(
        query.order_by(Settlement.create_time.desc(), Settlement.settlement_id.desc()).limit(limit)))
