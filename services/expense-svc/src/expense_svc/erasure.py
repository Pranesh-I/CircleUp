"""Takes a deleted account out of the ledgers (OPEN-18). See docs/domain-events.md, "Account deletion".

Debts concern other people too, so amounts, currency and dates stay. In place of the account stands a reference that is
different in every group. It is pseudonymous, not anonymous: with the deletion's ID it can be worked out again.
Nothing else is kept: open proposals are cancelled, and the person's descriptions are replaced.
"""
from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import Case, ColumnElement, CompoundSelect, LargeBinary, case, delete, func, literal, or_, select, union, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import InstrumentedAttribute

from circleup.common.v1 import events_pb2
from circleup_events import Handler
from circleup_events.contract import EVENT_TYPES

from . import store
from .models import (
    Base,
    Expense,
    ExpenseShare,
    LedgerEntry,
    PaymentReminder,
    Settlement,
    SettlementStatus,
    idempotency,
    messaging,
)

#: Instead of what the person wrote. A description may not be empty.
DESCRIPTION = "Expense"


def reference(event_id: str, group_id: uuid.UUID) -> str:
    """The same for every delivery of the event, so that what is found later joins what was replaced before."""
    return str(uuid.uuid5(uuid.UUID(event_id), str(group_id)))


async def account_deleted(session: AsyncSession, event: events_pb2.DomainEvent) -> None:
    account_id = event.account_deleted.account_id
    # Always in the same order, so that two deletions cannot block each other.
    groups = sorted(await session.scalars(_ledgers_with(account_id)))
    for group_id in groups:
        await store.lock_ledger(session, group_id)
        await _replace(session, group_id, account_id, reference(event.event_id, group_id))
    await session.execute(delete(PaymentReminder).where(or_(
        PaymentReminder.creditor_account_id == account_id, PaymentReminder.debtor_account_id == account_id))
        .execution_options(synchronize_session=False))
    await idempotency.forget(session, account_id)
    # Stored answers to other people's requests can name the account too.
    keys = idempotency.table
    await session.execute(delete(keys).where(func.pg_catalog.position(
        keys.c.response, literal(account_id.encode(), LargeBinary)) > 0))
    kept = bool(groups) or await _kept_before(session, event.event_id)
    message = events_pb2.AccountDataErased(
        account_id=account_id, deletion_event_id=event.event_id,
        outcome=events_pb2.ERASURE_OUTCOME_PSEUDONYMIZED if kept else events_pb2.ERASURE_OUTCOME_ERASED)
    message.erase_time.FromDatetime(store.now())
    await messaging.publish(session, message)


def _ledgers_with(account_id: str) -> CompoundSelect:
    return union(
        select(Expense.group_id).where(or_(Expense.payer_account_id == account_id, Expense.creator_account_id == account_id)),
        select(Expense.group_id).join(ExpenseShare, ExpenseShare.expense_id == Expense.expense_id)
        .where(ExpenseShare.account_id == account_id),
        select(Settlement.group_id).where(or_(Settlement.payer_account_id == account_id,
                                              Settlement.payee_account_id == account_id)),
        select(LedgerEntry.group_id).where(or_(LedgerEntry.debtor_account_id == account_id,
                                               LedgerEntry.creditor_account_id == account_id)))


async def _replace(session: AsyncSession, group_id: uuid.UUID, account_id: str, new: str) -> None:
    """Needs the ledger's lock. Every side of a record changes in one statement, because the table checks them together."""
    def swapped(column: InstrumentedAttribute[str]) -> Case[str]:
        return case((column == account_id, new), else_=column)

    async def change(table: type[Base], which: ColumnElement[bool], **values: Any) -> None:
        await session.execute(update(table).where(which).values(**values).execution_options(synchronize_session=False))

    await change(Settlement, (Settlement.group_id == group_id) & (Settlement.status == SettlementStatus.PROPOSED.value)
                 & or_(Settlement.payer_account_id == account_id, Settlement.payee_account_id == account_id),
                 status=SettlementStatus.CANCELLED.value, decide_time=store.now())
    await change(Settlement, (Settlement.group_id == group_id)
                 & or_(Settlement.payer_account_id == account_id, Settlement.payee_account_id == account_id),
                 payer_account_id=swapped(Settlement.payer_account_id), payee_account_id=swapped(Settlement.payee_account_id),
                 proposer_account_id=swapped(Settlement.proposer_account_id))
    await change(LedgerEntry, (LedgerEntry.group_id == group_id)
                 & or_(LedgerEntry.debtor_account_id == account_id, LedgerEntry.creditor_account_id == account_id),
                 debtor_account_id=swapped(LedgerEntry.debtor_account_id),
                 creditor_account_id=swapped(LedgerEntry.creditor_account_id))
    await change(ExpenseShare, (ExpenseShare.account_id == account_id) & ExpenseShare.expense_id.in_(
        select(Expense.expense_id).where(Expense.group_id == group_id)), account_id=new)
    await change(Expense, (Expense.group_id == group_id) & (Expense.creator_account_id == account_id),
                 creator_account_id=new, description=DESCRIPTION)
    await change(Expense, (Expense.group_id == group_id) & (Expense.payer_account_id == account_id), payer_account_id=new)


async def _kept_before(session: AsyncSession, event_id: str) -> bool:
    """Whether an earlier delivery of the event found records. The report about it says so."""
    sent = messaging.outbox
    bodies = await session.scalars(select(sent.c.body).where(
        sent.c.routing_key == EVENT_TYPES["account_data_erased"].routing_key,
        func.pg_catalog.position(sent.c.body, literal(event_id.encode(), LargeBinary)) > 0))
    return any(events_pb2.DomainEvent.FromString(body).account_data_erased.outcome == events_pb2.ERASURE_OUTCOME_PSEUDONYMIZED
               for body in bodies)


#: The same event may arrive again: once Group is done, daily while a report is missing, and after a restored backup.
EVENT_HANDLERS = {"account_deleted": Handler(apply=account_deleted, repeat=account_deleted)}
