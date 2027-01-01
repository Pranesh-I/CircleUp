"""Replay, simultaneous requests, other groups and the books after many random changes (CU-090)."""
from __future__ import annotations

import asyncio
import logging
import random
import uuid

import grpc
import pytest
from conftest import percent, split
from sqlalchemy import select

from circleup.expense.v1 import expense_pb2 as m
from circleup_grpc import error_reason
from expense_svc.models import Expense, LedgerEntry, Settlement, idempotency


async def outcomes(*calls) -> list:
    """The answer of each simultaneous call, or the reason why it was refused."""
    results = await asyncio.gather(*calls, return_exceptions=True)
    for result in results:
        if isinstance(result, BaseException) and not isinstance(result, grpc.aio.AioRpcError):
            raise result
    return [error_reason(r) if isinstance(r, grpc.aio.AioRpcError) else r for r in results]


# --- Replay ---------------------------------------------------------------------------------------------


async def test_a_repeated_expense_is_added_once(world, fails):
    group_id, (a, b, c) = world.new_group()
    first = await world.spend(a, group_id, 100, [a, b], key="k")
    assert await world.spend(a, group_id, 100, [a, b], key="k") == first
    with fails("ABORTED", "IDEMPOTENCY_KEY_REUSED"):
        await world.spend(a, group_id, 101, [a, b], key="k")
    await world.spend(b, group_id, 100, [a, b], key="k", payer_account_id=a)  # somebody else's key
    assert await world.count(Expense, group_id) == 2
    world.group.groups[group_id].leave(b)
    assert await world.spend(a, group_id, 100, [a, b], key="k") == first  # though b could no longer be added
    world.group.groups[group_id].leave(a)
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await world.spend(a, group_id, 100, [a, b], key="k")


async def test_a_repeated_proposal_is_made_once_and_stores_no_name(world, fails):
    group_id, (a, b, _) = world.new_group()
    await world.spend(a, group_id, 100, [a, b])
    first = await world.propose(b, group_id, b, a, 50, key="k")
    await world.decide(a, "Confirm", first)
    assert await world.propose(b, group_id, b, a, 50, key="k") == first
    with fails("ABORTED", "IDEMPOTENCY_KEY_REUSED"):
        await world.propose(b, group_id, b, a, 49, key="k")
    assert await world.count(Settlement, group_id) == 1
    async with world.sessions() as session:
        stored = await session.scalar(select(idempotency.table.c.response).where(
            idempotency.table.c.account_id == b, idempotency.table.c.group_id == group_id))
    assert m.ProposeSettlementResponse.FromString(stored).settlement.counterparty_display_name == ""


async def test_money_requests_need_a_key(world, fails):
    group_id, (a, b, _) = world.new_group()
    with fails("INVALID_ARGUMENT", "IDEMPOTENCY_KEY_REQUIRED"):
        await world.call(a, "CreateExpense", m.CreateExpenseRequest(group_id=group_id))
    with fails("INVALID_ARGUMENT", "IDEMPOTENCY_KEY_REQUIRED"):
        await world.call(a, "ProposeSettlement", m.ProposeSettlementRequest(group_id=group_id))


async def test_a_refused_request_does_not_use_up_its_key(world, fails):
    group_id, (a, b, _) = world.new_group()
    with fails("INVALID_ARGUMENT", "SPLIT_MISMATCH"):
        await world.spend(a, group_id, 100, {a: 1}, key="k")
    assert await world.spend(a, group_id, 100, {a: 40, b: 60}, key="k")


async def test_a_repeated_change_with_a_key_is_made_once(world):
    group_id, (a, b, _) = world.new_group()
    created = await world.spend(a, group_id, 100, [a, b])
    request = m.UpdateExpenseRequest(group_id=group_id, expense_id=created.expense_id, description="x", payer_account_id=a,
                                     amount_minor=60, expected_version=1, **split([a, b]))
    first = await world.call(a, "UpdateExpense", request, key="k")
    assert await world.call(a, "UpdateExpense", request, key="k") == first and first.expense.version == 2


# --- Simultaneous requests ------------------------------------------------------------------------------


async def test_the_same_expense_ten_times_at_once(world):
    group_id, (a, b, _) = world.new_group()
    found = await outcomes(*(world.spend(a, group_id, 100, [a, b], key="k") for _ in range(10)))
    assert len({e.expense_id for e in found}) == 1
    assert await world.count(Expense, group_id) == 1 and await world.books(group_id) == {a: 50, b: -50}


async def test_two_currencies_at_once(world):
    group_id, (a, b, _) = world.new_group()
    found = await outcomes(*(world.spend(a, group_id, 100, [a, b], currency_code=c) for c in ("INR", "USD") * 4))
    used = {e.currency_code for e in found if not isinstance(e, str)}
    assert len(used) == 1 and found.count("CURRENCY_MISMATCH") == 4


async def test_two_changes_of_the_same_version_at_once(world):
    group_id, (a, b, _) = world.new_group()
    created = await world.spend(a, group_id, 100, [a, b])
    found = await outcomes(*(world.change(a, created, amount_minor=n) for n in (20, 40, 60, 80)))
    (winner,) = [e for e in found if not isinstance(e, str)]
    assert found.count("STALE_VERSION") == 3
    assert await world.books(group_id) == {a: winner.amount_minor // 2, b: -winner.amount_minor // 2}


async def test_voiding_and_changing_at_once(world):
    group_id, (a, b, _) = world.new_group()
    created = await world.spend(a, group_id, 100, [a, b])
    await outcomes(world.void(a, created), world.change(a, created, amount_minor=10), world.void(a, created))
    assert await world.books(group_id) == {}  # voided last, or voided first and the change refused


async def test_a_debt_is_not_proposed_twice_at_once(world):
    group_id, (a, b, _) = world.new_group()
    await world.spend(a, group_id, 200, [a, b])
    found = await outcomes(*(world.propose(by, group_id, b, a, 40) for by in (a, b) * 4))
    assert found.count("FAILED_PRECONDITION") == 6  # 100 is owed: two of 40 fit


async def test_a_settlement_is_confirmed_once_and_never_with_another_decision(world):
    group_id, (a, b, _) = world.new_group()
    await world.spend(a, group_id, 200, [a, b])
    proposed = await world.propose(b, group_id, b, a, 100)
    found = await outcomes(*(world.decide(a, "Confirm", proposed) for _ in range(4)), world.decide(a, "Reject", proposed),
                           world.decide(b, "Cancel", proposed))
    (final,) = await world.settlements(a, group_id)
    winners = {s.status for s in found if not isinstance(s, str)}
    assert winners == {final.status}
    paid = final.status == m.SETTLEMENT_STATUS_CONFIRMED
    assert await world.books(group_id) == ({} if paid else {a: 100, b: -100})
    assert await world.count(LedgerEntry, group_id) == 1 + paid


async def test_confirming_while_the_expense_is_voided(world):
    group_id, (a, b, _) = world.new_group()
    spent = await world.spend(a, group_id, 200, [a, b])
    proposed = await world.propose(b, group_id, b, a, 100)
    confirmed, _ = await outcomes(world.decide(a, "Confirm", proposed), world.void(a, spent))
    # Paid first: b is owed it back. Voided first: there was nothing left to pay.
    assert await world.books(group_id) == ({} if confirmed == "FAILED_PRECONDITION" else {b: 100, a: -100})


# --- Other groups ---------------------------------------------------------------------------------------


async def test_a_member_of_one_group_reaches_nothing_in_another(world, fails):
    mine, (a, b, _) = world.new_group()
    theirs, (c, d, _) = world.new_group()
    await world.spend(a, mine, 100, [a, b])
    spent = await world.spend(c, theirs, 100, [c, d])
    proposed = await world.propose(d, theirs, d, c, 50)
    requests = {
        "CreateExpense": m.CreateExpenseRequest(group_id=theirs), "ListExpenses": m.ListExpensesRequest(group_id=theirs),
        "GetExpense": m.GetExpenseRequest(group_id=theirs, expense_id=spent.expense_id),
        "UpdateExpense": m.UpdateExpenseRequest(group_id=theirs, expense_id=spent.expense_id),
        "VoidExpense": m.VoidExpenseRequest(group_id=theirs, expense_id=spent.expense_id),
        "GetBalances": m.GetBalancesRequest(group_id=theirs), "GetSimplifiedDebts": m.GetSimplifiedDebtsRequest(group_id=theirs),
        "ProposeSettlement": m.ProposeSettlementRequest(group_id=theirs, payer_account_id=a, payee_account_id=c, amount_minor=1),
        "ListSettlements": m.ListSettlementsRequest(group_id=theirs),
        "RemindDebtor": m.RemindDebtorRequest(group_id=theirs, debtor_account_id=d),
        **{f"{w}Settlement": getattr(m, f"{w}SettlementRequest")(group_id=theirs, settlement_id=proposed.settlement_id)
           for w in ("Confirm", "Reject", "Cancel")}}
    methods = {method.name for method in m.DESCRIPTOR.services_by_name["ExpenseService"].methods}
    assert methods == {*requests, "GetMyObligations"}
    for method, request in requests.items():
        with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
            await world.call(a, method, request, key="k")
        with fails("UNAUTHENTICATED"):
            await world.call(None, method, request, key="k")

    # The right group with an item of the wrong one, and IDs that are none.
    for expense_id in (spent.expense_id, str(uuid.uuid4()), "x"):
        with fails("NOT_FOUND"):
            await world.call(a, "GetExpense", m.GetExpenseRequest(group_id=mine, expense_id=expense_id))
        with fails("NOT_FOUND"):
            await world.void(a, m.Expense(group_id=mine, expense_id=expense_id))
    for settlement_id in (proposed.settlement_id, str(uuid.uuid4()), "x"):
        with fails("NOT_FOUND"):
            await world.decide(a, "Confirm", m.Settlement(group_id=mine, settlement_id=settlement_id))
    assert await world.owed(a, theirs) == {} and await world.books(theirs) == {c: 50, d: -50}


async def test_somebody_in_two_groups_has_separate_debts(world):
    one, (a, b, _) = world.new_group()
    two, (c, *_) = world.new_group()
    world.group.groups[two].members.append(a)
    await world.spend(a, one, 100, [a, b])
    await world.spend(c, two, 30, {a: 30}, currency_code="EUR")
    found = (await world.call(a, "GetMyObligations", m.GetMyObligationsRequest())).obligations
    assert {(o.group_id, o.counterparty_account_id, o.net_minor, o.currency_code) for o in found} == {
        (one, b, 50, "INR"), (two, c, -30, "EUR")}


# --- The books ------------------------------------------------------------------------------------------


@pytest.mark.parametrize("seed", [1, 2, 3])
async def test_the_books_balance_after_many_random_changes(world, seed):
    """Awkward amounts, every kind of split, corrections, voids and settlements, several at a time."""
    dice = random.Random(seed)
    group_id, people = world.new_group(6)
    largest = 10**12

    async def step() -> None:
        actor = dice.choice(people)
        some, amount = dice.sample(people, dice.randint(1, 6)), dice.choice([1, 7, 100, 9_999, dice.randint(1, largest), largest])
        points = dict(zip(some, [10_000 - 1_111 * (len(some) - 1), *[1_111] * (len(some) - 1)], strict=True))
        kind = dice.choice([split(some), percent(points), split({some[0]: amount})])
        what = dice.random()
        if what < 0.5:
            await world.spend(actor, group_id, amount, some, payer_account_id=dice.choice(people), **kind)
            return
        expenses = (await world.call(actor, "ListExpenses", m.ListExpensesRequest(group_id=group_id))).expenses
        if what < 0.8 and expenses:
            chosen = dice.choice(expenses)
            if what < 0.7:
                await world.change(chosen.creator_account_id, chosen, amount_minor=amount, payer_account_id=actor, **kind)
            else:
                await world.void(chosen.creator_account_id, chosen)
            return
        owes = {other: -net for other, net in (await world.owed(actor, group_id)).items() if net < 0}
        if owes:
            payee = dice.choice(sorted(owes))
            await world.settle(group_id, actor, payee, dice.randint(1, owes[payee]))

    for _ in range(12):
        # Refusals are fine here (changed or voided in the meantime); a wrong sum is not.
        assert set(filter(lambda r: r is not None, await outcomes(*(step() for _ in range(4))))) <= {
            "STALE_VERSION", "FAILED_PRECONDITION", "SETTLEMENT_NOT_PENDING"}
    books = await world.books(group_id)
    assert await world.balances(people[0], group_id) == dict.fromkeys(people, 0) | books
    direct = {p: sum((await world.owed(p, group_id)).values()) for p in people}
    assert {p: n for p, n in direct.items() if n} == books
    reply = await world.call(people[0], "GetSimplifiedDebts", m.GetSimplifiedDebtsRequest(group_id=group_id))
    for debt in reply.debts:
        books[debt.debtor_account_id] += debt.amount_minor
        books[debt.creditor_account_id] -= debt.amount_minor
    assert not any(books.values())


async def test_logs_hold_no_descriptions_amounts_or_names(world, caplog):
    caplog.set_level(logging.DEBUG)
    group_id, (a, b, _) = world.new_group()
    spent = await world.spend(a, group_id, 123_456_789, [a, b], description="Secret present")
    await world.settle(group_id, b, a, 12_345_678)
    world.identity.down = True
    await world.void(a, spent)
    await world.owed(b, group_id)
    logged = "\n".join(str(record.__dict__) for record in caplog.records if record.name.startswith(("expense_svc", "circleup")))
    assert "identity call failed" in logged
    for private in ("Secret present", "123456789", "12345678", "Name "):
        assert private not in logged
