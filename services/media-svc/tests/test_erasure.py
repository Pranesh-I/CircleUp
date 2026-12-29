"""OPEN-18: what Media deletes with an account. The storage is a stand-in, so this needs no emulator."""
from __future__ import annotations

import asyncio
import datetime as dt
import uuid

import pytest
from sqlalchemy import delete, func, select, update

from circleup.common.v1 import events_pb2
from circleup_db import session_factory
from circleup_events import Consumer, JobRunner
from circleup_events.contract import EVENT_TYPES
from circleup_grpc import Unavailable
from media_svc import objects as names
from media_svc import store
from media_svc.erasure import EVENT_HANDLERS, JOB_HANDLERS
from media_svc.models import Album, Folder, Photo, Upload, jobs, messaging
from media_svc.work import Work

LIMITS = store.Limits(frozenset({"image/jpeg"}), 1000, 100_000)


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


class Files:
    def __init__(self) -> None:
        self.names: set[str] = set()
        self.down = False

    async def delete(self, *found: str) -> None:
        if self.down:
            raise Unavailable("down")
        self.names -= set(found)


class World:
    def __init__(self, sessions) -> None:
        self.sessions, self.files = sessions, Files()
        # Nothing here makes a thumbnail: that needs pictures, and test_work.py covers it.
        handlers = {name: work for name, work in Work(self.files, None).handlers().items() if name != store.MAKE_THUMBNAIL}
        self.runner = JobRunner(jobs, sessions, {**handlers, **JOB_HANDLERS})

    async def announce(self, account_id: str, group_id: uuid.UUID) -> uuid.UUID:
        upload_id = uuid.uuid4()
        async with self.sessions.begin() as session:
            await store.reserve(session, Upload(
                upload_id=upload_id, group_id=group_id, account_id=account_id, state="PENDING", content_type="image/jpeg",
                byte_size=100, sha256=bytes(32), caption="Us", expire_time=store.now() + dt.timedelta(minutes=10)), LIMITS)
        self.files.names.add(names.incoming(upload_id))
        return upload_id

    async def share(self, account_id: str, group_id: uuid.UUID) -> uuid.UUID:
        photo_id = await self.announce(account_id, group_id)
        async with self.sessions.begin() as session:
            await store.publish(session, *await store.lock_upload(session, photo_id), LIMITS, content_type="image/jpeg",
                                byte_size=90, width=1, height=1)
            await jobs.cancel(session, store.MAKE_THUMBNAIL, str(photo_id))
        self.files.names |= {names.original(photo_id), names.thumbnail(photo_id)}
        return photo_id

    async def work(self, passed: dt.timedelta = dt.timedelta()) -> None:
        """Let time pass for every waiting job, then run what is due."""
        table = jobs.table
        async with self.sessions.begin() as session:
            await session.execute(update(table).where(table.c.finish_time.is_(None)).values(
                due_time=table.c.due_time - passed, next_attempt_time=table.c.next_attempt_time - passed))
        while await self.runner.run_next():
            pass

    async def count(self, account_id: str) -> tuple[int, int]:
        async with self.sessions() as session:
            return (await session.scalar(select(func.count()).select_from(Photo).where(Photo.uploader_account_id == account_id)),
                    await session.scalar(select(func.count()).select_from(Upload).where(Upload.account_id == account_id)))


@pytest.fixture
async def world(db_engine):
    sessions = session_factory(db_engine)
    async with sessions.begin() as session:  # jobs that another test left waiting must not run in this one
        await session.execute(delete(jobs.table))
    return World(sessions)


async def test_photos_uploads_and_their_files_go_and_the_quota_is_free_again(world):
    ann, ben, one, two = str(uuid.uuid4()), str(uuid.uuid4()), uuid.uuid4(), uuid.uuid4()
    for group_id in (one, two):
        await world.share(ann, group_id)
    kept = await world.share(ben, one)
    await world.announce(ann, one)
    event_id = await delete_account(world.sessions, ann)
    assert (await world.count(ann))[0] == 0 and (await world.count(ben))[0] == 1
    async with world.sessions() as session:
        first, second = await session.get_one(Album, one), await session.get_one(Album, two)
        assert (first.used_bytes, first.reserved_bytes, second.used_bytes) == (90, 0, 0)
    await world.work()
    assert world.files.names == {names.original(kept), names.thumbnail(kept)}
    assert await reports(world.sessions, ann) == [], "a transfer that had begun could still arrive"
    await world.work(dt.timedelta(minutes=71))
    await world.work(dt.timedelta(minutes=2))
    assert await reports(world.sessions, ann) == [(event_id, "ERASED")]
    assert await world.count(ann) == (0, 0)


async def test_nothing_is_reported_while_a_file_is_left_also_not_for_the_repeated_event(world):
    ann, group_id = str(uuid.uuid4()), uuid.uuid4()
    await world.share(ann, group_id)
    await world.work(dt.timedelta(minutes=71))  # the upload is long over
    world.files.down = True
    event_id = await delete_account(world.sessions, ann)
    await world.work()
    await delete_account(world.sessions, ann, event_id)  # there is no photo left in the database by now
    await world.work(dt.timedelta(minutes=2))
    assert await reports(world.sessions, ann) == [] and len(world.files.names) == 2
    world.files.down = False
    await world.work(dt.timedelta(hours=2))
    await world.work(dt.timedelta(minutes=2))
    assert not world.files.names
    assert set(await reports(world.sessions, ann)) == {(event_id, "ERASED")}


async def test_an_account_without_photos_is_reported_at_once_and_again(world):
    ann = str(uuid.uuid4())
    event_id = await delete_account(world.sessions, ann)
    await world.work()
    assert await reports(world.sessions, ann) == [(event_id, "ERASED")]
    await delete_account(world.sessions, ann, event_id)
    await world.work()
    assert await reports(world.sessions, ann) == [(event_id, "ERASED")] * 2


async def test_a_folder_stays_without_its_creator(db_engine):
    sessions, group_id, account_id = session_factory(db_engine), uuid.uuid4(), str(uuid.uuid4())
    async with sessions.begin() as session:
        await store.open_album(session, group_id)
        session.add(Folder(folder_id=uuid.uuid4(), group_id=group_id, creator_account_id=account_id, name="Goa"))
    await delete_account(sessions, account_id)
    async with sessions() as session:
        folder = await session.scalar(select(Folder).where(Folder.group_id == group_id))
        assert (folder.name, folder.creator_account_id) == ("Goa", None)
