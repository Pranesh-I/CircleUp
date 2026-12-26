"""OPEN-18: what Notification deletes with an account."""
from __future__ import annotations

import asyncio
import uuid

from sqlalchemy import func, select

from circleup.common.v1 import events_pb2
from circleup_events import Consumer
from circleup_events.contract import EVENT_TYPES
from notification_svc.erasure import EVENT_HANDLERS
from notification_svc.models import Delivery, Device, Notification, Preferences, messaging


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


async def rows(world, account_id: str) -> list[int]:
    async with world.sessions() as session:
        return [await session.scalar(select(func.count()).select_from(table).where(table.account_id == account_id))
                for table in (Notification, Device, Preferences)]


async def test_everything_of_the_person_goes_and_nothing_of_others(world):
    ann, ben = world.new_account(), world.new_account()
    for person in (ann, ben):
        await world.register(person)
        await world.prefer(person, email=True)
    await world.notify(ann, ben)
    await world.run_jobs()
    async with world.sessions() as session:
        before = await session.scalar(select(func.count()).select_from(Delivery))
    event_id = await delete_account(world.sessions, ann)
    assert await rows(world, ann) == [0, 0, 0] and await rows(world, ben) == [1, 1, 1]
    async with world.sessions() as session:
        assert await session.scalar(select(func.count()).select_from(Delivery)) == before - 2  # push and email
    assert set(await world.deliveries(ben)) == {"PUSH", "EMAIL"}
    assert await reports(world.sessions, ann) == [(event_id, "ERASED")]


async def test_what_still_waits_is_not_delivered(world):
    ann = world.new_account()
    await world.register(ann)
    await world.notify(ann)
    await delete_account(world.sessions, ann)
    await world.run_jobs()
    assert not world.push.sent and await rows(world, ann) == [0, 0, 0]


async def test_the_same_event_again_erases_what_came_later_and_reports_again(world):
    ann = world.new_account()
    event_id = await delete_account(world.sessions, ann)
    await world.notify(ann)
    await delete_account(world.sessions, ann, event_id)
    assert await rows(world, ann) == [0, 0, 0]
    assert await reports(world.sessions, ann) == [(event_id, "ERASED")] * 2
