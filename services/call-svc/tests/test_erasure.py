"""OPEN-18: what Call removes with an account. The calls stay."""
from __future__ import annotations

import asyncio
import datetime as dt
import uuid

from sqlalchemy import func, select, update

from call_svc.app import event_handlers
from call_svc.erasure import JOB_HANDLERS
from call_svc.models import CallParticipant, CallSeat, jobs, messaging
from circleup.common.v1 import events_pb2
from circleup_events import Consumer, JobRunner
from circleup_events.contract import EVENT_TYPES


async def delete_account(sessions, account_id: str, event_id: str | None = None) -> str:
    """Deliver Identity's event as the broker would."""
    event_id = event_id or str(uuid.uuid4())
    event = events_pb2.DomainEvent(event_id=event_id, producer="identity-svc",
                                   account_deleted=events_pb2.AccountDeleted(account_id=account_id))
    consumer = Consumer(messaging, sessions, event_handlers(None), retry_seconds=0.01)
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
                for table in (CallParticipant, CallSeat)]


async def look_again(world) -> None:
    """Let the time until the next look pass."""
    async with world.sessions.begin() as session:
        await session.execute(update(jobs.table).values(
            next_attempt_time=jobs.table.c.next_attempt_time - dt.timedelta(minutes=1)))
    while await JobRunner(jobs, world.sessions, JOB_HANDLERS).run_next():
        pass


async def test_an_ended_call_stays_without_the_person(world):
    group_id, (ann, ben, _) = world.group_of()
    call = await world.start(ann, group_id)
    for person in (ann, ben):
        await world.enter(person, call)
    await world.end(ann, call)
    await world.sweep()
    event_id = await delete_account(world.sessions, ann)
    assert await rows(world, ann) == [0, 0] and await rows(world, ben) == [1, 1]
    seen = await world.view(ben, call)
    assert seen.initiator_account_id == "" and ann not in [p.account_id for p in seen.participants]
    assert await reports(world.sessions, ann) == [(event_id, "ERASED")]


async def test_an_open_call_goes_on_and_the_seat_is_kept_until_livekit_confirms(world):
    group_id, people = world.group_of(4)
    ann = people[0]
    call = await world.start(ann, group_id)
    for person in people[:3]:
        await world.enter(person, call)
    world.livekit.down = True
    event_id = await delete_account(world.sessions, ann)
    assert await rows(world, ann) == [1, 1] and await reports(world.sessions, ann) == []
    await look_again(world)
    assert await reports(world.sessions, ann) == []
    world.livekit.down = False
    await world.sweep()
    assert world.livekit.people(call.call_id) == set(people[1:3])
    await look_again(world)
    assert await rows(world, ann) == [0, 0] and await reports(world.sessions, ann) == [(event_id, "ERASED")]
    assert (await world.row(call)).end_time is None


async def test_the_same_event_again_erases_what_came_later(world):
    group_id, (ann, ben, _) = world.group_of()
    event_id = await delete_account(world.sessions, ann)
    await world.start(ben, group_id)  # still rings the person, whom Group has not removed yet
    assert await rows(world, ann) == [1, 0]
    await delete_account(world.sessions, ann, event_id)
    assert await rows(world, ann) == [0, 0]
    assert await reports(world.sessions, ann) == [(event_id, "ERASED")] * 2
