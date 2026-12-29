"""CU-067: what the database itself guarantees, whatever the code does."""
from __future__ import annotations

import datetime as dt
import uuid

import pytest
from sqlalchemy import delete, func, insert, inspect, select, update
from sqlalchemy.exc import IntegrityError

from circleup_db import migrate
from circleup_db.testing import admin_url, disposable_database
from location_svc.models import Base, LatestPosition, LocationPin, SharingSession

NOW = dt.datetime(2026, 12, 24, 9, tzinfo=dt.UTC)
HOUR = dt.timedelta(hours=1)
PLACE = {"latitude": 10.0, "longitude": 20.0, "accuracy_meters": 5.0, "capture_time": NOW}


def sharing(**values):
    return insert(SharingSession).values({
        "session_id": uuid.uuid4(), "group_id": uuid.uuid4(), "account_id": "a1", "consent_time": NOW, "start_time": NOW,
        "expire_time": NOW + HOUR, "lease_until": NOW} | values)


async def refused(session, statement, constraint):
    with pytest.raises(IntegrityError, match=constraint):
        async with session.begin_nested():
            await session.execute(statement)


async def test_a_session_lasts_at_most_four_hours_and_one_is_active_per_member_and_group(db_session):
    group_id, session_id = uuid.uuid4(), uuid.uuid4()
    await db_session.execute(sharing(session_id=session_id, group_id=group_id, expire_time=NOW + 4 * HOUR))
    await refused(db_session, sharing(expire_time=NOW + 4 * HOUR + dt.timedelta(seconds=1)), "duration")
    await refused(db_session, sharing(expire_time=NOW), "duration")
    await refused(db_session, sharing(group_id=group_id), "uq_sharing_session_active")
    await refused(db_session, sharing(consent_time=None), "consent_time")
    this = update(SharingSession).where(SharingSession.session_id == session_id)
    await refused(db_session, this.values(status="STOPPED"), "end_time")
    await refused(db_session, this.values(end_time=NOW), "end_time")
    await db_session.execute(this.values(status="STOPPED", end_time=NOW))
    await db_session.execute(sharing(group_id=group_id))


async def test_only_one_position_per_session_and_none_without_it(db_session):
    session_id = uuid.uuid4()
    position = {"session_id": session_id, "sequence": 1} | PLACE
    await refused(db_session, insert(LatestPosition).values(position), "fk_latest_position")
    await db_session.execute(sharing(session_id=session_id))
    await db_session.execute(insert(LatestPosition).values(position))
    await refused(db_session, insert(LatestPosition).values(position | {"sequence": 2}), "pk_latest_position")
    await refused(db_session, update(LatestPosition).values(latitude=91), "place")
    await db_session.execute(delete(SharingSession).where(SharingSession.session_id == session_id))
    assert await db_session.scalar(select(func.count()).select_from(LatestPosition)
                                   .where(LatestPosition.session_id == session_id)) == 0


async def test_a_pin_lasts_at_most_a_day(db_session):
    pin = {"pin_id": uuid.uuid4(), "group_id": uuid.uuid4(), "account_id": "a1", "label": "", "create_time": NOW} | PLACE
    await refused(db_session, insert(LocationPin).values(pin | {"expire_time": NOW + 25 * HOUR}), "lifetime")
    await refused(db_session, insert(LocationPin).values(pin | {"expire_time": NOW + HOUR, "label": "x" * 101}), "label")
    await db_session.execute(insert(LocationPin).values(pin | {"expire_time": NOW + 24 * HOUR}))


def test_coordinates_are_only_in_the_two_tables_that_are_cleaned_up():
    with_place = {t.name for t in Base.metadata.sorted_tables if "latitude" in t.columns}
    assert with_place == {"latest_position", "location_pin"}
    assert list(Base.metadata.tables["location_svc.latest_position"].primary_key.columns.keys()) == ["session_id"]


def test_migration_upgrades_downgrades_and_matches_the_models():
    from sqlalchemy import create_engine

    with disposable_database("location_svc", admin_url()) as database:
        migrate.upgrade("location_svc", database.migrator)
        migrate.check("location_svc", database.migrator)
        migrate.downgrade("location_svc", database.migrator, "0002")
        engine = create_engine(database.migrator.url)
        with engine.connect() as connection:
            assert set(inspect(connection).get_table_names("location_svc")) == {"alembic_version", "inbox", "outbox"}
        engine.dispose()
        migrate.upgrade("location_svc", database.migrator)
        migrate.check("location_svc", database.migrator)
