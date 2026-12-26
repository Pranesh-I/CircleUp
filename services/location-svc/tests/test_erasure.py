"""OPEN-18: what Location deletes with an account. Needs no Redis."""
from __future__ import annotations

import asyncio
import datetime as dt
import uuid

from sqlalchemy import func, select

from circleup.common.v1 import events_pb2
from circleup_db import session_factory
from circleup_events import Consumer
from circleup_events.contract import EVENT_TYPES
from location_svc import store
from location_svc.erasure import EVENT_HANDLERS
from location_svc.models import LatestPosition, LocationPin, SharingSession, messaging
from location_svc.values import Place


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


def somewhere() -> Place:
    return Place(10.5, 20.5, 5, dt.datetime.now(dt.UTC))


async def share(sessions, account_id: str) -> store.Sample:
    """An open session with a stored position, and a pin. Returns the sample that comes next."""
    group_id = uuid.uuid4()
    async with sessions.begin() as session:
        row = await store.start(session, group_id, account_id, dt.timedelta(minutes=15), await store.database_time(session))
        await store.add_pin(session, group_id, account_id, somewhere(), "Here")
        sample = store.Sample(row.session_id, group_id, account_id, 1, somewhere())
        assert await store.store(session, [sample]) == {str(group_id)}
    return store.Sample(sample.session_id, group_id, account_id, 2, somewhere())


async def rows(sessions, account_id: str) -> list[int]:
    async with sessions() as session:
        positions = await session.scalar(select(func.count()).select_from(LatestPosition).join(
            SharingSession, SharingSession.session_id == LatestPosition.session_id)
            .where(SharingSession.account_id == account_id))
        return [positions] + [await session.scalar(select(func.count()).select_from(table).where(
            table.account_id == account_id)) for table in (SharingSession, LocationPin)]


async def test_sessions_positions_and_pins_go_and_a_late_sample_is_dropped(db_engine):
    sessions = session_factory(db_engine)
    ann, ben = str(uuid.uuid4()), str(uuid.uuid4())
    late = await share(sessions, ann)
    await share(sessions, ann)
    await share(sessions, ben)
    async with sessions.begin() as session:  # an ended session counts too
        await store.stop(session, late.group_id, late.session_id, ann)
    event_id = await delete_account(sessions, ann)
    assert await rows(sessions, ann) == [0, 0, 0] and await rows(sessions, ben) == [1, 1, 1]
    async with sessions.begin() as session:
        assert await store.store(session, [late]) == set()
        assert await session.get(LatestPosition, late.session_id) is None
    assert await reports(sessions, ann) == [(event_id, "ERASED")]


async def test_the_same_event_again_erases_what_came_later(db_engine):
    sessions, ann = session_factory(db_engine), str(uuid.uuid4())
    event_id = await delete_account(sessions, ann)
    await share(sessions, ann)
    await delete_account(sessions, ann, event_id)
    assert await rows(sessions, ann) == [0, 0, 0]
    assert await reports(sessions, ann) == [(event_id, "ERASED")] * 2
