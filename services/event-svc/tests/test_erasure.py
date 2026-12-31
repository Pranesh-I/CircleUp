"""OPEN-18: what Event removes with an account. The events stay."""
from __future__ import annotations

import asyncio
import uuid

from conftest import CHANGED, REMINDER, ahead
from sqlalchemy import func, select

from circleup.call.v1 import call_pb2 as c
from circleup.common.v1 import events_pb2
from circleup.event.v1 import event_pb2 as e
from circleup_events import Consumer
from circleup_events.contract import EVENT_TYPES
from event_svc.erasure import EVENT_HANDLERS
from event_svc.models import Event, EventCall, Journey, Rsvp, idempotency, jobs, messaging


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


async def test_the_event_stays_without_its_creator_and_their_answer(world):
    group_id, (olga, ann, ben) = world.new_group()
    event = await world.create(ann, group_id, key="k1")
    await world.answer(ann, event, "YES")
    await world.answer(ben, event, "YES")
    event_id = await delete_account(world.sessions, ann)
    world.group.groups[group_id].members.remove(ann)
    now = await world.get(ben, event)
    assert (now.creator_account_id, now.title, now.rsvp_counts.yes, now.version) == ("", "Dinner", 1, event.version)
    async with world.sessions() as session:
        stored = await session.get_one(Event, uuid.UUID(event.event_id))
        assert stored.known_account_ids == sorted((olga, ben))
        assert await session.scalar(select(func.count()).select_from(Rsvp).where(Rsvp.account_id == ann)) == 0
        assert await session.scalar(select(func.count()).select_from(idempotency.table).where(
            idempotency.table.c.account_id == ann)) == 0
    assert await reports(world.sessions, ann) == [(event_id, "ERASED")]
    await world.change(olga, now, title="Lunch")


async def test_their_journey_is_removed(world):
    group_id, (olga, ann, ben) = world.new_group()
    event = await world.create(olga, group_id, start_time=ahead(hours=1))
    await world.go(ann, event, "ARRIVED")
    await world.go(ben, event, "ON_THE_WAY", key="k1")  # The stored answer to Ben names Ann too.
    await delete_account(world.sessions, ann)
    async with world.sessions() as session:
        assert await session.scalar(select(func.count()).select_from(Journey).where(Journey.account_id == ann)) == 0
        assert await session.scalar(select(func.count()).select_from(idempotency.table).where(
            idempotency.table.c.account_id == ben)) == 0
    assert [j.account_id for j in (await world.day(ben, event)).journeys] == [ben]


async def test_nobody_is_told_reminded_or_called_for_them_any_more(world):
    group_id, (olga, ann, ben) = world.new_group()
    event = await world.create(ann, group_id, reminder_minutes_before=[60], start_action=e.START_ACTION_CALL,
                               call_kind=c.CALL_KIND_AUDIO)
    for person in (ann, ben):
        await world.answer(person, event, "YES")
    # Two messages wait while Notification is down: one also for Ben, one for Ann alone.
    world.notification.down = True
    event = await world.change(olga, event, place=e.Place(name="Park"))
    alone = await world.create(ann, group_id)
    await world.change(olga, alone, place=e.Place(name="Park"))
    await delete_account(world.sessions, ann)
    world.group.groups[group_id].members.remove(ann)
    world.notification.down = False
    await world.run_jobs()
    assert world.told(event, CHANGED) == [[ben]] and world.told(alone, CHANGED) == []
    await world.pass_time(event, days=1, hours=23, minutes=30)
    await world.run_jobs()
    assert world.told(event, REMINDER) == [[ben]]
    await world.pass_time(event, minutes=31)
    await world.run_jobs()
    async with world.sessions() as session:
        assert await session.scalar(select(func.count()).select_from(EventCall).where(
            EventCall.event_id == uuid.UUID(event.event_id))) == 0
        payloads = await session.scalars(select(jobs.table.c.payload))
        assert not [p for p in payloads if ann in p.get("accounts", ())]


async def test_a_call_that_they_asked_for_is_not_started(world):
    group_id, (_, ann, _) = world.new_group()
    event = await world.create(ann, group_id, start_time=ahead(hours=1))
    world.calls.down = True
    assert await world.trigger(ann, event, e.START_ACTION_CALL, key="c1", call_kind=c.CALL_KIND_AUDIO) == "", "it waits"
    async with world.sessions() as session:
        assert await session.scalar(select(func.count()).select_from(EventCall).where(EventCall.account_id == ann)) == 1
    await delete_account(world.sessions, ann)
    async with world.sessions() as session:
        assert await session.scalar(select(func.count()).select_from(EventCall).where(EventCall.account_id == ann)) == 0


async def test_answers_stored_for_other_people_do_not_name_them(world):
    group_id, (olga, ann, _) = world.new_group()
    event = await world.create(ann, group_id)
    await world.change(olga, event, key="k2", title="Lunch")
    await delete_account(world.sessions, ann)
    async with world.sessions() as session:
        bodies = await session.scalars(select(idempotency.table.c.response))
        assert not [body for body in bodies if ann.encode() in body]


async def test_the_same_event_again_erases_what_came_later(world):
    group_id, (_, ann, ben) = world.new_group()
    event = await world.create(ben, group_id)
    event_id = await delete_account(world.sessions, ann)
    await world.answer(ann, event, "MAYBE")
    await delete_account(world.sessions, ann, event_id)
    assert (await world.get(ben, event)).rsvp_counts.maybe == 0
    assert await reports(world.sessions, ann) == [(event_id, "ERASED")] * 2
