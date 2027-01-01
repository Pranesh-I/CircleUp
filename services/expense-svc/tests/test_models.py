"""The database refuses what must never be true (CU-085). circleup-db tests the migration itself."""
from __future__ import annotations

import datetime as dt
import uuid

import pytest
from sqlalchemy.exc import IntegrityError

from expense_svc.models import Expense, ExpenseShare, Ledger, LedgerEntry, PaymentReminder, Settlement

NOW = dt.datetime(2026, 12, 24, tzinfo=dt.timezone.utc)


async def ledger(session, **values) -> uuid.UUID:
    group_id = uuid.uuid4()
    session.add(Ledger(**({"group_id": group_id, "currency_code": "INR"} | values)))
    await session.flush()
    return group_id


def expense(group_id, /, **values) -> Expense:
    return Expense(**({"expense_id": uuid.uuid4(), "group_id": group_id, "description": "x", "payer_account_id": "a",
                       "amount_minor": 1, "split_method": "EQUAL", "creator_account_id": "a", "expense_time": NOW} | values))


def settlement(group_id, /, **values) -> Settlement:
    return Settlement(**({"settlement_id": uuid.uuid4(), "group_id": group_id, "payer_account_id": "a",
                          "payee_account_id": "b", "amount_minor": 1, "proposer_account_id": "a"} | values))


async def test_defaults(db_session):
    group_id = await ledger(db_session)
    spent, paid = expense(group_id), settlement(group_id)
    db_session.add_all([spent, paid])
    await db_session.flush()
    await db_session.refresh(spent)
    await db_session.refresh(paid)
    assert (spent.status, spent.version, paid.status, paid.decide_time) == ("ACTIVE", 1, "PROPOSED", None)


async def test_a_currency_has_three_capital_letters(db_session):
    with pytest.raises(IntegrityError):
        await ledger(db_session, currency_code="inr")


@pytest.mark.parametrize("values", [
    {"amount_minor": 0}, {"amount_minor": 1_000_000_000_001}, {"split_method": "OTHER"}, {"status": "OTHER"},
    {"payer_account_id": ""}, {"creator_account_id": ""}, {"description": ""}, {"description": "x" * 201}, {"version": 0},
    {"group_id": uuid.UUID(int=0)},
], ids=str)
async def test_impossible_expenses(db_session, values):
    db_session.add(expense(await ledger(db_session), **values))
    with pytest.raises(IntegrityError):
        await db_session.flush()


@pytest.mark.parametrize("values", [{"amount_minor": -1}, {"account_id": ""}, {"basis_points": -1}, {"basis_points": 10_001}],
                         ids=str)
async def test_impossible_shares(db_session, values):
    spent = expense(await ledger(db_session))
    db_session.add(spent)
    await db_session.flush()
    db_session.add(ExpenseShare(**({"expense_id": spent.expense_id, "account_id": "a", "amount_minor": 1} | values)))
    with pytest.raises(IntegrityError):
        await db_session.flush()


@pytest.mark.parametrize("values", [
    {"amount_minor": 0}, {"status": "OTHER"}, {"status": "CONFIRMED"}, {"decide_time": NOW}, {"payee_account_id": "a"},
    {"payee_account_id": ""}, {"proposer_account_id": "c"},
], ids=str)
async def test_impossible_settlements(db_session, values):
    db_session.add(settlement(await ledger(db_session), **values))
    with pytest.raises(IntegrityError):
        await db_session.flush()


@pytest.mark.parametrize("values", [
    {"amount_minor": 0}, {"amount_minor": -1}, {"creditor_account_id": "a"}, {"expense_version": None}, {"expense_id": None},
], ids=str)
async def test_impossible_entries(db_session, values):
    group_id = await ledger(db_session)
    spent = expense(group_id)
    db_session.add(spent)
    await db_session.flush()
    db_session.add(LedgerEntry(**({"group_id": group_id, "debtor_account_id": "a", "creditor_account_id": "b",
                                   "amount_minor": 1, "expense_id": spent.expense_id, "expense_version": 1} | values)))
    with pytest.raises(IntegrityError):
        await db_session.flush()


@pytest.mark.parametrize("values", [{"creditor_account_id": ""}, {"debtor_account_id": ""}, {"debtor_account_id": "a"},
                                    {"group_id": uuid.UUID(int=0)}], ids=str)
async def test_impossible_reminders(db_session, values):
    db_session.add(PaymentReminder(**({"group_id": await ledger(db_session), "creditor_account_id": "a",
                                       "debtor_account_id": "b", "remind_time": NOW} | values)))
    with pytest.raises(IntegrityError):
        await db_session.flush()


async def test_nothing_is_booked_twice(db_session):
    group_id = await ledger(db_session)
    spent, paid = expense(group_id), settlement(group_id)
    db_session.add_all([spent, paid])
    await db_session.flush()
    for cause in ({"expense_id": spent.expense_id, "expense_version": 1}, {"settlement_id": paid.settlement_id}):
        def entry(cause=cause):
            return LedgerEntry(group_id=group_id, debtor_account_id="a", creditor_account_id="b", amount_minor=1, **cause)

        db_session.add(entry())
        await db_session.flush()
        with pytest.raises(IntegrityError):
            async with db_session.begin_nested():
                db_session.add(entry())
