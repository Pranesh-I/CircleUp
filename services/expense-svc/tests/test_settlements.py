"""Balances, simplified debts, settlements and what a former member sees (CU-088, CU-089)."""
from __future__ import annotations

import uuid

import pytest
from conftest import split
from fakes import name_of

from circleup.expense.v1 import expense_pb2 as m
from circleup.group.v1 import group_pb2 as g
from expense_svc.models import LedgerEntry, Settlement


async def debts(world, account_id: str, group_id: str) -> list[tuple[str, str, int]]:
    reply = await world.call(account_id, "GetSimplifiedDebts", m.GetSimplifiedDebtsRequest(group_id=group_id))
    return [(d.debtor_account_id, d.creditor_account_id, d.amount_minor) for d in reply.debts]


async def test_balances_and_simplified_debts(world):
    """a owes b, b owes c: one payment from a to c is enough. It is a suggestion and no direct debt."""
    group_id, (a, b, c, d) = world.new_group(4)
    await world.spend(b, group_id, 100, {a: 100})
    await world.spend(c, group_id, 100, {b: 100})
    assert await world.balances(d, group_id) == {a: -100, b: 0, c: 100, d: 0}
    assert await debts(world, d, group_id) == [(a, c, 100)]
    assert await world.owed(a, group_id) == {b: -100}
    assert await world.owed(b, group_id) == {a: 100, c: -100}
    assert await world.owed(d, group_id) == {}


async def test_only_a_direct_debt_can_be_settled(world, fails):
    """Decided on 24 December 2026."""
    group_id, (a, b, c) = world.new_group()
    await world.spend(b, group_id, 100, {a: 100})
    await world.spend(c, group_id, 100, {b: 100})
    for payer, payee, amount in ((a, c, 100), (a, b, 101), (b, a, 1), (a, str(uuid.uuid4()), 1)):
        with fails("FAILED_PRECONDITION"):
            await world.propose(payer, group_id, payer, payee, amount)
    await world.settle(group_id, a, b, 100)
    assert await world.owed(a, group_id) == {} and await world.balances(a, group_id) == {a: 0, b: -100, c: 100}


async def test_a_settlement_counts_only_once_the_other_person_confirms_it(world, fails):
    group_id, (a, b, c) = world.new_group()
    await world.spend(a, group_id, 100, [a, b])
    proposed = await world.propose(b, group_id, b, a, 30)
    assert (proposed.status, proposed.proposer_account_id, proposed.currency_code) == (m.SETTLEMENT_STATUS_PROPOSED, b, "INR")
    assert proposed.counterparty_display_name == name_of(a) and not proposed.HasField("decide_time")
    assert await world.books(group_id) == {a: 50, b: -50}
    with fails("PERMISSION_DENIED", "SELF_CONFIRMATION"):
        await world.decide(b, "Confirm", proposed)
    with fails("PERMISSION_DENIED", "SELF_CONFIRMATION"):
        await world.decide(b, "Reject", proposed)
    with fails("PERMISSION_DENIED"):
        await world.decide(a, "Cancel", proposed)
    for what in ("Confirm", "Reject", "Cancel"):  # not even the owner of the group
        with fails("NOT_FOUND"):
            await world.decide(c, what, proposed)
    confirmed = await world.decide(a, "Confirm", proposed)
    assert confirmed.status == m.SETTLEMENT_STATUS_CONFIRMED and confirmed.HasField("decide_time")
    assert confirmed.counterparty_display_name == name_of(b)
    assert await world.decide(a, "Confirm", proposed) == confirmed  # a repeat changes nothing
    assert await world.books(group_id) == {a: 20, b: -20}
    assert await world.count(LedgerEntry, group_id) == 2
    for account, what in ((a, "Reject"), (b, "Cancel")):
        with fails("FAILED_PRECONDITION", "SETTLEMENT_NOT_PENDING"):
            await world.decide(account, what, proposed)


@pytest.mark.parametrize(("what", "by_proposer"), [("Reject", False), ("Cancel", True)])
async def test_a_proposal_that_comes_to_nothing(world, fails, what, by_proposer):
    """The person who is owed may propose as well."""
    group_id, (a, b, _) = world.new_group()
    await world.spend(a, group_id, 100, [a, b])
    proposed = await world.propose(a, group_id, b, a, 50)
    with fails("FAILED_PRECONDITION"):  # the same payment, reported by the other person too
        await world.propose(b, group_id, b, a, 50)
    ended = await world.decide(a if by_proposer else b, what, proposed)
    assert await world.decide(a if by_proposer else b, what, proposed) == ended
    with fails("FAILED_PRECONDITION", "SETTLEMENT_NOT_PENDING"):
        await world.decide(b, "Confirm", proposed)
    assert await world.books(group_id) == {a: 50, b: -50}
    assert await world.propose(b, group_id, b, a, 50)


async def test_refused_proposals(world, fails):
    group_id, (a, b, c) = world.new_group()
    await world.spend(a, group_id, 100, [a, b])
    for payer, payee, amount in ((b, a, 0), (b, a, -1), (b, b, 1), ("", b, 1), (b, "a\x00", 1)):
        with fails("INVALID_ARGUMENT"):
            await world.propose(b, group_id, payer, payee, amount)
    with fails("PERMISSION_DENIED"):  # between two other people
        await world.propose(c, group_id, b, a, 50)
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await world.propose(str(uuid.uuid4()), group_id, b, a, 50)
    empty, (d, e, _) = world.new_group()
    with fails("FAILED_PRECONDITION"):
        await world.propose(d, empty, d, e, 1)
    assert await world.count(Settlement, group_id) == 0


async def test_a_proposal_from_before_the_void_is_not_confirmed_for_more_than_the_debt_that_is_left(world, fails):
    group_id, (a, b, _) = world.new_group()
    await world.spend(a, group_id, 60, [a, b])
    voided = await world.spend(a, group_id, 100, [a, b])
    proposed = await world.propose(b, group_id, b, a, 80)
    await world.void(a, voided)
    with fails("FAILED_PRECONDITION"):
        await world.decide(a, "Confirm", proposed)
    assert (await world.settlements(a, group_id))[0].status == m.SETTLEMENT_STATUS_PROPOSED
    assert await world.books(group_id) == {a: 30, b: -30}
    await world.decide(a, "Reject", proposed)
    await world.settle(group_id, b, a, 30)
    assert await world.books(group_id) == {}


async def test_an_expense_voided_after_a_former_member_settled_is_owed_back_to_them(world, fails):
    group_id, (a, b, _) = world.new_group()
    spent = await world.spend(a, group_id, 100, [a, b])
    world.group.groups[group_id].leave(b)
    await world.settle(group_id, b, a, 50)
    assert await world.owed(b, group_id) == {} == await world.books(group_id)
    await world.void(a, spent)
    assert await world.owed(b, group_id) == {a: 50} and await world.owed(a, group_id) == {b: -50}
    assert await world.balances(a, group_id) == {**dict.fromkeys(world.group.groups[group_id].members, 0), a: -50, b: 50}
    with fails("FAILED_PRECONDITION"):
        await world.propose(b, group_id, b, a, 50)
    back = await world.decide(a, "Confirm", await world.propose(b, group_id, a, b, 50))
    assert back.status == m.SETTLEMENT_STATUS_CONFIRMED
    assert await world.owed(b, group_id) == {} == await world.books(group_id)


@pytest.mark.parametrize("ending", ["left", "closed", "suspended"])
async def test_only_their_own_debts_are_left_to_a_former_member(world, fails, ending):
    group_id, (a, b, c) = world.new_group()
    own, foreign = await world.spend(a, group_id, 90, [a, b, c]), await world.spend(b, group_id, 40, [a, b])
    between_others = await world.propose(b, group_id, b, a, 10)
    group = world.group.groups[group_id]
    if ending == "left":
        group.leave(c)
    elif ending == "closed":
        group.close()
    else:
        group.status = g.GROUP_STATUS_SUSPENDED
    code, reason = ("FAILED_PRECONDITION", "GROUP_NOT_ACTIVE") if ending == "suspended" else ("PERMISSION_DENIED", "NOT_A_MEMBER")

    refused = {
        "CreateExpense": m.CreateExpenseRequest(group_id=group_id, description="x", payer_account_id=c, currency_code="INR",
                                                amount_minor=1, **split([c])),
        "ListExpenses": m.ListExpensesRequest(group_id=group_id),
        "GetExpense": m.GetExpenseRequest(group_id=group_id, expense_id=own.expense_id),
        "UpdateExpense": m.UpdateExpenseRequest(group_id=group_id, expense_id=foreign.expense_id),
        "VoidExpense": m.VoidExpenseRequest(group_id=group_id, expense_id=own.expense_id),
        "GetBalances": m.GetBalancesRequest(group_id=group_id),
        "GetSimplifiedDebts": m.GetSimplifiedDebtsRequest(group_id=group_id),
    }
    for method, request in refused.items():
        with fails(code, reason):
            await world.call(c, method, request, key="k")

    world.identity.asked.clear()
    (obligation,) = [o for o in (await world.call(c, "GetMyObligations", m.GetMyObligationsRequest())).obligations]
    assert (obligation.group_id, obligation.counterparty_account_id, obligation.net_minor, obligation.currency_code) == (
        group_id, a, -30, "INR")
    assert obligation.counterparty_display_name == name_of(a)
    assert await world.settlements(c, group_id) == []
    assert world.identity.asked == {a}  # no name of anybody else
    with fails("NOT_FOUND"):
        await world.decide(c, "Confirm", between_others)
    with fails("PERMISSION_DENIED"):
        await world.propose(c, group_id, b, a, 1)

    for what, by in (("Cancel", c), ("Reject", a)):
        await world.decide(by, what, await world.propose(c, group_id, c, a, 30))
    await world.decide(c, "Confirm", await world.propose(a, group_id, c, a, 30))
    assert await world.owed(c, group_id) == {}
    assert [s.status for s in await world.settlements(c, group_id)] == [
        m.SETTLEMENT_STATUS_CONFIRMED, m.SETTLEMENT_STATUS_REJECTED, m.SETTLEMENT_STATUS_CANCELLED]
    assert await world.books(group_id) == {a: 10, b: -10}


async def test_listing_settlements(world, fails):
    group_id, (a, b, c) = world.new_group()
    await world.spend(a, group_id, 300, [a, b, c])
    first, second = await world.propose(b, group_id, b, a, 10), await world.propose(c, group_id, c, a, 20)
    await world.decide(a, "Confirm", second)
    mine = await world.settlements(b, group_id)
    assert [s.settlement_id for s in mine] == [second.settlement_id, first.settlement_id]
    assert [s.counterparty_display_name for s in mine] == ["", name_of(a)]  # c's settlement is not b's
    for status, expected in ((m.SETTLEMENT_STATUS_PROPOSED, first), (m.SETTLEMENT_STATUS_CONFIRMED, second)):
        assert [s.settlement_id for s in await world.settlements(b, group_id, status=status)] == [expected.settlement_id]
    page = await world.call(b, "ListSettlements", m.ListSettlementsRequest(group_id=group_id, page_size=1))
    (rest,) = await world.settlements(b, group_id, page_size=1, page_token=page.next_page_token)
    assert rest.settlement_id == first.settlement_id
    with fails("INVALID_ARGUMENT"):
        await world.settlements(b, group_id, status=9)
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await world.settlements(str(uuid.uuid4()), group_id)


async def test_names_are_left_out_while_identity_does_not_answer(world):
    group_id, (a, b, _) = world.new_group()
    await world.spend(a, group_id, 100, [a, b])
    world.identity.down = True
    assert (await world.settle(group_id, b, a, 20)).counterparty_display_name == ""
    (obligation,) = (await world.call(b, "GetMyObligations", m.GetMyObligationsRequest())).obligations
    assert (obligation.net_minor, obligation.counterparty_display_name) == (-30, "")
