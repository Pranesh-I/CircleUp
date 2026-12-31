"""The database refuses what must never be true (CU-095). circleup-db tests the migration itself."""
from __future__ import annotations

import datetime as dt
import uuid

import pytest
from sqlalchemy.exc import IntegrityError

from event_svc.models import Event, EventCall, Journey, Rsvp

START = dt.datetime(2030, 6, 1, 18, tzinfo=dt.timezone.utc)


def event(**values) -> Event:
    return Event(**({"event_id": uuid.uuid4(), "group_id": uuid.uuid4(), "creator_account_id": "a", "title": "Dinner",
                     "start_time": START, "time_zone": "Asia/Kolkata", "start_action": "NOTIFY"} | values))


async def stored(session) -> uuid.UUID:
    new = event()
    session.add(new)
    await session.flush()
    return new.event_id


async def test_defaults(db_session):
    new = event()
    db_session.add(new)
    await db_session.flush()
    await db_session.refresh(new)
    assert (new.status, new.version, new.reminder_minutes, new.known_account_ids, new.description, new.end_time) == (
        "SCHEDULED", 1, [], [], "", None)


async def test_an_event_without_its_creator_is_possible(db_session):
    db_session.add(event(creator_account_id=None, reminder_minutes=[40320, 60, 1], end_time=START + dt.timedelta(hours=1),
                         start_action="CALL", call_kind="VIDEO", latitude=-90, longitude=180))
    await db_session.flush()


@pytest.mark.parametrize("values", [
    {"title": ""}, {"title": "x" * 201}, {"description": "x" * 4001}, {"creator_account_id": ""}, {"time_zone": ""},
    {"place_name": "x" * 201}, {"place_address": "x" * 501}, {"latitude": 1.0}, {"latitude": 91.0, "longitude": 0.0},
    {"latitude": 0.0, "longitude": -181.0}, {"latitude": float("nan"), "longitude": 0.0}, {"end_time": START},
    {"status": "ENDED"}, {"start_action": "RING"}, {"start_action": "CALL"}, {"call_kind": "AUDIO"},
    {"start_action": "CALL", "call_kind": "HOLOGRAM"}, {"reminder_minutes": [0]}, {"reminder_minutes": [40321]},
    {"reminder_minutes": [1, 2, 3, 4, 5, 6]}, {"version": 0},
], ids=str)
async def test_impossible_events(db_session, values):
    db_session.add(event(**values))
    with pytest.raises(IntegrityError):
        await db_session.flush()


@pytest.mark.parametrize("values", [{"answer": "PERHAPS"}, {"account_id": ""}, {"event_id": uuid.UUID(int=0)}], ids=str)
async def test_impossible_answers(db_session, values):
    event_id = await stored(db_session)
    db_session.add(Rsvp(**({"event_id": event_id, "account_id": "a", "answer": "YES", "answer_time": START} | values)))
    with pytest.raises(IntegrityError):
        await db_session.flush()


@pytest.mark.parametrize("values", [{"account_id": ""}, {"leave_time": None}, {"event_id": uuid.UUID(int=0)}], ids=str)
async def test_impossible_journeys(db_session, values):
    event_id = await stored(db_session)
    db_session.add(Journey(**({"event_id": event_id, "account_id": "a", "leave_time": START} | values)))
    with pytest.raises(IntegrityError):
        await db_session.flush()


@pytest.mark.parametrize("values", [
    {"call_kind": "X"}, {"account_id": ""}, {"call_id": ""}, {"event_id": uuid.UUID(int=0)}], ids=str)
async def test_impossible_calls(db_session, values):
    event_id = await stored(db_session)
    db_session.add(EventCall(**({"trigger_id": uuid.uuid4(), "event_id": event_id, "account_id": "a", "call_kind": "AUDIO",
                                 "expire_time": START} | values)))
    with pytest.raises(IntegrityError):
        await db_session.flush()
