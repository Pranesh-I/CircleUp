"""Adding, reading, changing and voiding expenses (CU-085 to CU-087)."""
from __future__ import annotations

import uuid

import pytest
from conftest import amounts, percent, split
from google.protobuf.timestamp_pb2 import Timestamp

from circleup.expense.v1 import expense_pb2 as m
from circleup.group.v1 import group_pb2 as g
from expense_svc.models import Expense, LedgerEntry


def view(expense: m.Expense) -> m.GetExpenseRequest:
    return m.GetExpenseRequest(group_id=expense.group_id, expense_id=expense.expense_id)


async def test_an_equal_expense(world):
    group_id, (a, b, c) = world.new_group()
    spent = Timestamp(seconds=1_766_000_000)
    created = await world.spend(b, group_id, 10_000, [c, a, b], description="  Dinner ", expense_time=spent)
    assert (created.description, created.payer_account_id, created.creator_account_id) == ("Dinner", b, b)
    assert created.currency_code == "INR"
    assert (created.amount_minor, created.version, created.status) == (10_000, 1, m.EXPENSE_STATUS_ACTIVE)
    assert amounts(created) == {a: 3334, b: 3333, c: 3333} and created.expense_time == spent
    assert (await world.call(c, "GetExpense", view(created))).expense == created
    assert await world.books(group_id) == {b: 6667, a: -3334, c: -3333}


async def test_a_list_of_one_period_only(world, fails):
    """By the time of the expense, however late it was entered."""
    group_id, (a, b, _) = world.new_group()
    times = [Timestamp(seconds=1_766_000_000 + hour * 3600) for hour in range(4)]
    made = {t: (await world.spend(a, group_id, 100, [a, b], expense_time=times[t])).expense_id for t in (3, 0, 2, 1)}

    async def listed(**values) -> list[str]:
        return [e.expense_id for e in (await world.call(
            b, "ListExpenses", m.ListExpensesRequest(group_id=group_id, **values))).expenses]

    assert await listed(expense_after=times[1], expense_before=times[3]) == [made[1], made[2]]
    assert await listed(expense_after=times[3]) == [made[3]] and await listed(expense_before=times[1]) == [made[0]]
    with fails("INVALID_ARGUMENT"):
        await listed(expense_after=Timestamp(seconds=10**15))


async def test_exact_amounts_with_a_payer_who_takes_no_share(world):
    group_id, (a, b, c) = world.new_group()
    created = await world.spend(a, group_id, 100, {b: 99, c: 1}, payer_account_id=a)
    assert amounts(created) == {b: 99, c: 1}
    assert await world.books(group_id) == {a: 100, b: -99, c: -1}


async def test_somebody_else_may_have_paid(world):
    group_id, (a, b, _) = world.new_group()
    created = await world.spend(a, group_id, 100, [a, b], payer_account_id=b)
    assert (created.creator_account_id, created.payer_account_id) == (a, b)
    assert await world.books(group_id) == {a: -50, b: 50}


async def test_percentages(world):
    group_id, (a, b, c) = world.new_group()
    created = await world.spend(a, group_id, 100, [a], **percent({a: 3333, b: 3333, c: 3334}))
    assert amounts(created) == {a: 33, b: 33, c: 34}
    assert {s.account_id: s.basis_points for s in created.shares} == {a: 3333, b: 3333, c: 3334}
    assert await world.books(group_id) == {a: 67, b: -33, c: -34}


@pytest.mark.parametrize(("values", "reason"), [
    ({"amount_minor": 0}, None), ({"amount_minor": -5}, None), ({"amount_minor": 10**12 + 1}, None),
    ({"currency_code": "inr"}, None), ({"currency_code": "XYZ"}, None), ({"currency_code": ""}, None),
    ({"description": " "}, None), ({"description": "x" * 201}, None), ({"description": "a\x00b"}, None),
    ({"split_method": m.SPLIT_METHOD_UNSPECIFIED}, None), ({"split_method": 9}, None), ({"shares": []}, None),
    ({"expense_time": Timestamp(seconds=-1)}, None), ({"expense_time": Timestamp(seconds=10**15)}, None),
    ({"payer_account_id": str(uuid.uuid4())}, None), ({"payer_account_id": ""}, None),
    ("stranger", None), ("twice", None), ("negative", None), ("negative percentage", None),
    ("too little", "SPLIT_MISMATCH"), ("too much", "SPLIT_MISMATCH"), ("not 100%", "SPLIT_MISMATCH"),
], ids=str)
async def test_refused_input_leaves_nothing_behind(world, fails, values, reason):
    group_id, (a, b, _) = world.new_group()
    if isinstance(values, str):
        values = {"stranger": split([a, str(uuid.uuid4())]), "twice": split([a, a]), "negative": split({a: 101, b: -1}),
                  "negative percentage": percent({a: 10_001, b: -1}), "too little": split({a: 50, b: 49}),
                  "too much": split({a: 50, b: 51}), "not 100%": percent({a: 5000, b: 4999})}[values]
    with fails("INVALID_ARGUMENT", reason):
        await world.spend(a, group_id, 100, [a, b], **values)
    assert await world.count(Expense, group_id) == 0
    # A refused first expense does not fix the currency either.
    assert (await world.spend(a, group_id, 100, [a, b], currency_code="EUR")).currency_code == "EUR"


async def test_the_first_expense_fixes_the_currency(world, fails):
    group_id, (a, b, _) = world.new_group()
    first = await world.spend(a, group_id, 100, [a, b])
    with fails("FAILED_PRECONDITION", "CURRENCY_MISMATCH"):
        await world.spend(b, group_id, 100, [a, b], currency_code="USD")
    await world.void(a, first)
    with fails("FAILED_PRECONDITION", "CURRENCY_MISMATCH"):
        await world.spend(b, group_id, 100, [a, b], currency_code="USD")


async def test_only_the_creator_changes_or_voids_an_expense(world, fails):
    group_id, (owner, member, payer) = world.new_group()
    created = await world.spend(member, group_id, 100, [owner, member], payer_account_id=payer)
    for other in (owner, payer):
        with fails("PERMISSION_DENIED"):
            await world.change(other, created, amount_minor=50)
        with fails("PERMISSION_DENIED"):
            await world.void(other, created)
    assert await world.books(group_id) == {payer: 100, owner: -50, member: -50}


async def test_a_change_corrects_the_ledger_and_keeps_its_history(world, fails):
    group_id, (a, b, c) = world.new_group()
    created = await world.spend(a, group_id, 100, [a, b])
    changed = await world.change(a, created, amount_minor=90, payer_account_id=b, description="Lunch", **split([a, b, c]))
    assert (changed.version, changed.description, amounts(changed)) == (2, "Lunch", {a: 30, b: 30, c: 30})
    assert (changed.expense_id, changed.create_time, changed.currency_code) == (created.expense_id, created.create_time, "INR")
    assert await world.books(group_id) == {b: 60, a: -30, c: -30}
    assert await world.count(LedgerEntry, group_id) == 4  # one, its reversal, and two new ones
    with fails("ABORTED", "STALE_VERSION"):
        await world.change(a, created, amount_minor=1)
    with fails("INVALID_ARGUMENT", "SPLIT_MISMATCH"):
        await world.change(a, changed, **split({a: 1}))
    assert (await world.call(b, "GetExpense", view(created))).expense == changed
    assert await world.books(group_id) == {b: 60, a: -30, c: -30}


async def test_voiding_takes_everything_back_once(world, fails):
    group_id, (a, b, _) = world.new_group()
    created = await world.change(a, await world.spend(a, group_id, 101, [a, b]), amount_minor=77)
    voided = await world.void(a, created)
    assert (voided.status, voided.version, voided.amount_minor) == (m.EXPENSE_STATUS_VOIDED, 3, 77)
    assert await world.void(a, created) == voided
    assert await world.books(group_id) == {}
    with fails("FAILED_PRECONDITION"):
        await world.change(a, voided)


async def test_an_expense_with_somebody_who_left_can_be_voided_but_not_changed(world, fails):
    """Decided on 24 December 2026."""
    group_id, (a, b, c) = world.new_group()
    shared, paid = await world.spend(a, group_id, 100, [a, c]), await world.spend(a, group_id, 60, [a, b], payer_account_id=c)
    world.group.groups[group_id].leave(c)
    for expense in (shared, paid):
        with fails("FAILED_PRECONDITION"):
            await world.change(a, expense, description="Only the text")
        with fails("FAILED_PRECONDITION"):
            await world.change(a, expense, payer_account_id=a, **split([a, b]))
    assert await world.owed(c, group_id) == {a: -50 + 30, b: 30}
    await world.void(a, shared)
    assert await world.owed(c, group_id) == {a: 30, b: 30}
    await world.void(a, paid)
    assert await world.owed(c, group_id) == {} == await world.books(group_id)
    with fails("INVALID_ARGUMENT"):
        await world.spend(a, group_id, 100, [a, c])


async def test_somebody_who_left_cannot_change_their_own_expense(world, fails):
    group_id, (a, b, _) = world.new_group()
    created = await world.spend(b, group_id, 100, [a, b])
    world.group.groups[group_id].leave(b)
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await world.change(b, created)
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await world.void(b, created)


async def test_pages_newest_first(world, fails):
    group_id, (a, b, _) = world.new_group()
    created = [(await world.spend(a, group_id, 100 + n, [a, b])).expense_id for n in range(5)]
    seen, token = [], ""
    while True:
        reply = await world.call(b, "ListExpenses", m.ListExpensesRequest(group_id=group_id, page_size=2, page_token=token))
        assert len(reply.expenses) <= 2 and all(sum(amounts(e).values()) == e.amount_minor for e in reply.expenses)
        seen += [e.expense_id for e in reply.expenses]
        if not (token := reply.next_page_token):
            break
    assert seen == created[::-1]
    for values in ({"page_size": -1}, {"page_token": "x"}):
        with fails("INVALID_ARGUMENT"):
            await world.call(b, "ListExpenses", m.ListExpensesRequest(group_id=group_id, **values))


async def test_a_new_group_has_no_expenses_and_no_debts(world):
    group_id, people = world.new_group()
    reply = await world.call(people[0], "ListExpenses", m.ListExpensesRequest(group_id=group_id))
    assert (list(reply.expenses), reply.next_page_token) == ([], "")
    assert await world.balances(people[1], group_id) == dict.fromkeys(people, 0)
    assert not (await world.call(people[1], "GetSimplifiedDebts", m.GetSimplifiedDebtsRequest(group_id=group_id))).debts
    assert await world.settlements(people[0], group_id) == []


async def test_group_states(world, fails):
    """Restricted: correct and settle, but add nothing. Suspended or closed: only one's own debts."""
    group_id, (a, b, _) = world.new_group()
    created, group = await world.spend(a, group_id, 100, [a, b]), world.group.groups[group_id]
    group.status = g.GROUP_STATUS_RESTRICTED
    with fails("FAILED_PRECONDITION", "GROUP_NOT_ACTIVE"):
        await world.spend(a, group_id, 100, [a, b])
    created = await world.change(a, created, amount_minor=80)
    await world.void(a, await world.change(a, created, amount_minor=60))
    group.status = g.GROUP_STATUS_SUSPENDED
    for call in (world.change(a, created), world.void(a, created), world.balances(a, group_id),
                 world.call(a, "GetExpense", view(created))):
        with fails("FAILED_PRECONDITION", "GROUP_NOT_ACTIVE"):
            await call
    group.status, group.expenses_enabled = g.GROUP_STATUS_ACTIVE, False
    with fails("FAILED_PRECONDITION", "FEATURE_DISABLED"):
        await world.spend(a, group_id, 100, [a, b])


async def test_nothing_is_allowed_while_group_does_not_answer(world, fails):
    group_id, (a, b, _) = world.new_group()
    created = await world.spend(a, group_id, 100, [a, b])
    world.group.down = True
    for call in (world.spend(a, group_id, 100, [a, b]), world.void(a, created), world.balances(a, group_id),
                 world.settlements(a, group_id), world.propose(b, group_id, b, a, 50)):
        with fails("UNAVAILABLE"):
            await call
    assert await world.owed(b, group_id) == {a: -50}  # one's own debts need no permission
