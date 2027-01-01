"""OPEN-18: a deleted account leaves the ledgers, and every debt stays."""
from __future__ import annotations

import asyncio
import uuid

from sqlalchemy import String, cast, func, select

from circleup.common.v1 import events_pb2
from circleup.expense.v1 import expense_pb2 as m
from circleup_events import Consumer
from circleup_events.contract import EVENT_TYPES
from expense_svc.erasure import EVENT_HANDLERS, reference
from expense_svc.models import Expense, ExpenseShare, LedgerEntry, PaymentReminder, Settlement, idempotency, messaging


async def delete_account(sessions, account_id: str, event_id: str | None = None) -> str:
    """Deliver Identity's event as the broker would."""
    event_id = event_id or str(uuid.uuid4())
    event = events_pb2.DomainEvent(event_id=event_id, producer="identity-svc",
                                   account_deleted=events_pb2.AccountDeleted(account_id=account_id))
    consumer = Consumer(messaging, sessions, EVENT_HANDLERS, retry_seconds=0.01)
    async with asyncio.timeout(20):
        # A task of its own, because the consumer changes the context of its caller.
        assert await asyncio.create_task(consumer.process(
            EVENT_TYPES["account_deleted"], event.SerializeToString(), "identity-svc"))
    return event_id


async def reports(sessions, account_id: str) -> list[tuple[str, str]]:
    """What Identity is told about the account: for which deletion, and with which outcome."""
    async with sessions() as session:
        bodies = await session.scalars(select(messaging.outbox.c.body).where(
            messaging.outbox.c.routing_key == EVENT_TYPES["account_data_erased"].routing_key)
            .order_by(messaging.outbox.c.create_time))
        found = [events_pb2.DomainEvent.FromString(body).account_data_erased for body in bodies]
    assert all(r.HasField("erase_time") for r in found)
    return [(r.deletion_event_id, events_pb2.ErasureOutcome.Name(r.outcome).removeprefix("ERASURE_OUTCOME_"))
            for r in found if r.account_id == account_id]


async def mentions(world, account_id: str) -> int:
    """In how many rows the account's ID still is, in any column."""
    async with world.sessions() as session:
        found = 0
        for table in (Expense, ExpenseShare, LedgerEntry, PaymentReminder, Settlement):
            row = cast(table.__table__.table_valued(), String)
            found += await session.scalar(select(func.count()).select_from(table).where(row.contains(account_id)))
        keys = (await session.execute(select(idempotency.table.c.account_id, idempotency.table.c.response))).all()
        return found + sum(account_id == who or account_id.encode() in answer for who, answer in keys)


def renamed(books: dict[str, int], old: str, new: str) -> dict[str, int]:
    return {new if account == old else account: amount for account, amount in books.items()}


async def test_every_debt_stays_under_a_reference_that_differs_by_group(world):
    one, (ann, ben, cem) = world.new_group()
    two, (dan, _) = world.new_group(2)
    world.group.groups[two].members.append(ann)
    await world.spend(ann, one, 1000, [ann, ben, cem], description="Ann's birthday")
    changed = await world.spend(ben, one, 100, [ann, ben, cem])
    await world.change(ben, changed, amount_minor=700)
    await world.void(cem, await world.spend(cem, one, 90, [ann, cem]))
    await world.settle(one, ben, ann, 50)
    await world.spend(dan, two, 500, [ann, dan])
    await world.remind(ann, one, cem)
    await world.remind(dan, two, ann)
    before = {group_id: await world.books(group_id) for group_id in (one, two)}
    assert await mentions(world, ann) > 15, "the search finds the account while it is there"
    event_id = await delete_account(world.sessions, ann)
    assert await mentions(world, ann) == 0
    names = {group_id: reference(event_id, uuid.UUID(group_id)) for group_id in (one, two)}
    assert len({ann, *names.values()}) == 3
    for group_id, books in before.items():
        assert await world.books(group_id) == renamed(books, ann, names[group_id])
    assert await reports(world.sessions, ann) == [(event_id, "PSEUDONYMIZED")]
    # The others see the debt, and nothing of what the person wrote.
    assert names[one] in await world.owed(ben, one)
    listed = (await world.call(ben, "ListExpenses", m.ListExpensesRequest(group_id=one))).expenses
    assert sorted(e.description for e in listed) == ["Dinner", "Dinner", "Expense"]


async def test_open_proposals_are_cancelled_and_decided_ones_stay(world):
    group_id, (ann, ben, cem) = world.new_group()
    await world.spend(ann, group_id, 900, [ann, ben, cem])
    await world.settle(group_id, cem, ann, 100)
    await world.propose(ben, group_id, ben, ann, 200)
    await world.spend(ben, group_id, 300, [cem, ben])
    others = await world.propose(cem, group_id, cem, ben, 20)
    await delete_account(world.sessions, ann)
    status = {s.amount_minor: m.SettlementStatus.Name(s.status).removeprefix("SETTLEMENT_STATUS_")
              for person in (ben, cem) for s in await world.settlements(person, group_id)}
    assert status == {100: "CONFIRMED", 200: "CANCELLED", 20: "PROPOSED"}
    await world.decide(ben, "Confirm", others)


async def test_an_expense_with_the_reference_can_still_be_corrected(world):
    group_id, (ann, ben, cem) = world.new_group()
    expense = await world.spend(ben, group_id, 900, [ann, ben, cem])
    event_id = await delete_account(world.sessions, ann)
    await world.void(ben, expense)
    assert await world.books(group_id) == {} and event_id


async def test_what_was_added_later_joins_the_same_reference(world):
    group_id, (ann, ben) = world.new_group(2)
    await world.spend(ben, group_id, 100, [ann, ben])
    event_id = await delete_account(world.sessions, ann)
    await world.spend(ben, group_id, 300, [ann, ben])  # Group had not removed the person yet
    await delete_account(world.sessions, ann, event_id)
    name = reference(event_id, uuid.UUID(group_id))
    assert await world.books(group_id) == {name: -200, ben: 200} and await mentions(world, ann) == 0
    await delete_account(world.sessions, ann, event_id)
    assert await reports(world.sessions, ann) == [(event_id, "PSEUDONYMIZED")] * 3, "still true, though nothing was left to do"


async def test_somebody_without_expenses_leaves_nothing(world):
    ann = str(uuid.uuid4())
    event_id = await delete_account(world.sessions, ann)
    await delete_account(world.sessions, ann, event_id)
    assert await reports(world.sessions, ann) == [(event_id, "ERASED")] * 2


async def test_two_people_of_a_group_at_the_same_moment(world):
    group_id, (ann, ben, cem) = world.new_group()
    await world.spend(ann, group_id, 900, [ann, ben, cem])
    first, second = await asyncio.gather(delete_account(world.sessions, ann), delete_account(world.sessions, ben))
    key = uuid.UUID(group_id)
    assert await world.books(group_id) == {reference(first, key): 600, reference(second, key): -300, cem: -300}
