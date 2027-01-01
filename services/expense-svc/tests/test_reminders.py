"""Reminding somebody of what they owe (CU-263)."""
from __future__ import annotations

import asyncio
import datetime as dt
import uuid

import pytest

from circleup.expense.v1 import expense_pb2 as m
from circleup.notification.v1 import notification_pb2 as n
from expense_svc.currencies import describe

DAY = dt.timedelta(hours=24)


async def claims(world, account_id: str) -> dict[str, m.Obligation]:
    reply = await world.call(account_id, "GetMyObligations", m.GetMyObligationsRequest())
    return {o.counterparty_account_id: o for o in reply.obligations}


async def test_the_debtor_is_told_who_asks_and_for_how_much(world):
    group_id, (asha, ravi, _) = world.new_group()
    await world.spend(asha, group_id, 100_000, [asha, ravi])
    assert not (await claims(world, asha))[ravi].HasField("next_reminder_time")
    before = dt.datetime.now(dt.timezone.utc)
    reply = await world.remind(asha, group_id, ravi)
    (sent,) = world.notification.to(ravi)
    assert (sent.kind, sent.group_id, list(sent.account_ids)) == (n.NOTIFICATION_KIND_SETTLEMENT_CHANGED, group_id, [ravi])
    assert dict(sent.data) == {"group_id": group_id, "creditor_id": asha, "amount": "₹500"}
    assert before + DAY <= reply.next_reminder_time.ToDatetime(tzinfo=dt.timezone.utc) <= before + DAY + dt.timedelta(minutes=1)
    assert (await claims(world, asha))[ravi].next_reminder_time == reply.next_reminder_time
    assert not (await claims(world, ravi))[asha].HasField("next_reminder_time"), "only the creditor learns it"


async def test_once_a_day_for_each_debtor(world, fails):
    group_id, (asha, ravi, meera) = world.new_group()
    await world.spend(asha, group_id, 300, [asha, ravi, meera])
    await world.remind(asha, group_id, ravi)
    with fails("FAILED_PRECONDITION", "REMINDED_ALREADY"):
        await world.remind(asha, group_id, ravi)
    await world.remind(asha, group_id, meera)
    await world.pass_time(group_id, DAY)
    assert not (await claims(world, asha))[ravi].HasField("next_reminder_time")
    await world.remind(asha, group_id, ravi)
    assert len(world.notification.to(ravi)) == 2 and len(world.notification.to(meera)) == 1


async def test_requests_at_once_and_repeats_remind_once(world):
    group_id, (asha, ravi, _) = world.new_group()
    await world.spend(asha, group_id, 300, [asha, ravi])
    results = await asyncio.gather(*(world.remind(asha, group_id, ravi) for _ in range(5)), return_exceptions=True)
    assert sum(isinstance(r, m.RemindDebtorResponse) for r in results) == 1 and len(world.notification.to(ravi)) == 1
    await world.pass_time(group_id, DAY)
    key = uuid.uuid4().hex
    assert await world.remind(asha, group_id, ravi, key) == await world.remind(asha, group_id, ravi, key)
    assert len(world.notification.to(ravi)) == 2


async def test_only_for_money_that_is_owed_directly_and_not_paid_yet(world, fails):
    group_id, (asha, ravi, meera) = world.new_group()
    with fails("FAILED_PRECONDITION"):  # no expense yet
        await world.remind(asha, group_id, ravi)
    await world.spend(asha, group_id, 1000, [asha, ravi])
    for creditor, debtor in ((ravi, asha), (asha, meera), (asha, asha), (asha, str(uuid.uuid4())), (asha, "")):
        with fails("FAILED_PRECONDITION"):
            await world.remind(creditor, group_id, debtor)
    await world.propose(ravi, group_id, ravi, asha, 200)
    await world.remind(asha, group_id, ravi)
    assert world.notification.to(ravi)[0].data["amount"] == "₹3"
    await world.pass_time(group_id, DAY)
    await world.propose(ravi, group_id, ravi, asha, 300)
    with fails("FAILED_PRECONDITION"):  # all of it waits for Asha's answer
        await world.remind(asha, group_id, ravi)


async def test_nobody_outside_the_group_reminds_or_is_reminded(world, fails):
    group_id, (asha, ravi, _) = world.new_group()
    await world.spend(asha, group_id, 1000, [asha, ravi])
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await world.remind(str(uuid.uuid4()), group_id, ravi)
    world.group.groups[group_id].leave(ravi)
    with fails("FAILED_PRECONDITION"):
        await world.remind(asha, group_id, ravi)
    world.group.groups[group_id].expenses_enabled = False
    with fails("FAILED_PRECONDITION", "FEATURE_DISABLED"):
        await world.remind(asha, group_id, ravi)
    assert not world.notification.accepted


async def test_a_reminder_that_was_not_accepted_does_not_count(world, fails):
    group_id, (asha, ravi, _) = world.new_group()
    await world.spend(asha, group_id, 1000, [asha, ravi])
    world.notification.down = True
    with fails("UNAVAILABLE"):
        await world.remind(asha, group_id, ravi)
    world.notification.down = False
    await world.remind(asha, group_id, ravi)
    assert len(world.notification.to(ravi)) == 1


@pytest.mark.parametrize(("amount", "code", "text"), [
    (50_000, "INR", "₹500"), (125_050, "INR", "₹1,250.50"), (5, "INR", "₹0.05"), (1200, "EUR", "EUR 12.00"),
    (1500, "JPY", "JPY 1,500"), (10_005, "KWD", "KWD 10.005"),
])
def test_amounts_as_people_read_them(amount, code, text):
    assert describe(amount, code) == text
