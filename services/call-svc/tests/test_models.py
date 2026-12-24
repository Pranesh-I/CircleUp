"""CU-101: what the database itself guarantees, whatever the code does."""
from __future__ import annotations

import datetime as dt
import uuid

import pytest
from sqlalchemy import create_engine, insert, inspect, update
from sqlalchemy.exc import IntegrityError

from call_svc.models import Call, CallParticipant, CallSeat, CallTrigger
from circleup_db import migrate
from circleup_db.testing import admin_url, disposable_database

NOW = dt.datetime(2026, 12, 24, 9, tzinfo=dt.UTC)
HOUR = dt.timedelta(hours=1)


def a_call(**values):
    return insert(Call).values({
        "call_id": uuid.uuid4(), "group_id": uuid.uuid4(), "initiator_account_id": "a1", "kind": "AUDIO",
        "maximum_participants": 8, "rules_revision": 1, "start_time": NOW, "ring_until": NOW,
        "end_deadline": NOW + HOUR} | values)


def a_seat(call_id, number, account="a1", **values):
    return insert(CallSeat).values({
        "seat_id": uuid.uuid4(), "call_id": call_id, "account_id": account, "number": number, "reserve_time": NOW,
        "connect_deadline": NOW, "lease_until": NOW} | values)


async def refused(session, statement, constraint):
    with pytest.raises(IntegrityError, match=constraint):
        async with session.begin_nested():
            await session.execute(statement)


async def test_a_call_has_at_most_eight_seats_and_one_hour(db_session):
    call_id = uuid.uuid4()
    await db_session.execute(a_call(call_id=call_id))
    second = dt.timedelta(seconds=1)
    await refused(db_session, a_call(end_deadline=NOW + HOUR + second), "ck_call_duration")
    await refused(db_session, a_call(end_deadline=NOW - second), "ck_call_duration")
    for wrong in (0, 9):
        await refused(db_session, a_call(maximum_participants=wrong), "ck_call_maximum_participants")
        await refused(db_session, a_seat(call_id, wrong), "ck_call_seat_number")
    this = update(Call).where(Call.call_id == call_id)
    await refused(db_session, this.values(status="ENDED"), "ck_call_end_time")
    await refused(db_session, this.values(end_time=NOW), "ck_call_end_time")


async def test_a_group_has_one_open_call(db_session):
    call_id, group_id = uuid.uuid4(), uuid.uuid4()
    await db_session.execute(a_call(call_id=call_id, group_id=group_id))
    await refused(db_session, a_call(group_id=group_id), "uq_call_open_group_id")
    await db_session.execute(update(Call).where(Call.call_id == call_id).values(status="ENDED", end_time=NOW))
    await db_session.execute(a_call(group_id=group_id))


async def test_a_seat_is_taken_until_its_holder_is_out(db_session):
    call_id, seat_id = uuid.uuid4(), uuid.uuid4()
    await db_session.execute(a_call(call_id=call_id))
    await db_session.execute(a_seat(call_id, 1, seat_id=seat_id))
    await refused(db_session, a_seat(call_id, 1, "a2"), "uq_call_seat_number")
    await refused(db_session, a_seat(call_id, 2), "uq_call_seat_open_account_id")
    this = update(CallSeat).where(CallSeat.seat_id == seat_id)
    await refused(db_session, this.values(cut_time=NOW), "ck_call_seat_cut_time")
    await db_session.execute(this.values(end_time=NOW))
    await refused(db_session, a_seat(call_id, 1, "a2"), "uq_call_seat_number")
    await db_session.execute(this.values(cut_time=NOW))
    await db_session.execute(a_seat(call_id, 1, "a2"))


async def test_people_and_triggers_need_a_call_and_a_known_status(db_session):
    call_id, group_id = uuid.uuid4(), uuid.uuid4()
    person = {"call_id": call_id, "account_id": "a1", "status": "RINGING"}
    await refused(db_session, insert(CallParticipant).values(person), "fk_call_participant_call_id_call")
    await db_session.execute(a_call(call_id=call_id, group_id=group_id))
    await refused(db_session, insert(CallParticipant).values(person | {"status": "MAYBE"}), "ck_call_participant_status")
    await db_session.execute(insert(CallParticipant).values(person))
    trigger = {"group_id": group_id, "event_id": "e1", "trigger_id": "t1", "call_id": call_id}
    await db_session.execute(insert(CallTrigger).values(trigger))
    await refused(db_session, insert(CallTrigger).values(trigger), "pk_call_trigger")


def test_migration_upgrades_downgrades_and_matches_the_models():
    with disposable_database("call_svc", admin_url()) as database:
        migrate.upgrade("call_svc", database.migrator)
        migrate.check("call_svc", database.migrator)
        migrate.downgrade("call_svc", database.migrator, "0002")
        engine = create_engine(database.migrator.url)
        with engine.connect() as connection:
            assert set(inspect(connection).get_table_names("call_svc")) == {"alembic_version", "inbox", "outbox"}
        engine.dispose()
        migrate.upgrade("call_svc", database.migrator)
        migrate.check("call_svc", database.migrator)
