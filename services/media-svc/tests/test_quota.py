"""Reservations and limits under concurrency (CU-076, CU-083). Real database, no storage needed."""
from __future__ import annotations

import asyncio
import datetime as dt
import uuid

import pytest

from circleup_db import session_factory
from circleup_grpc import FailedPrecondition, ResourceExhausted
from media_svc import store
from media_svc.models import Album, Upload, UploadState
from media_svc.store import MAXIMUM_GROUP_BYTES, Limits

TYPES = frozenset({"image/jpeg"})


def limits(group_bytes=MAXIMUM_GROUP_BYTES, file_bytes=10_000_000) -> Limits:
    return Limits(TYPES, file_bytes, group_bytes)


def new(group_id, size=10_000_000) -> Upload:
    return Upload(upload_id=uuid.uuid4(), group_id=group_id, account_id="a", state="PENDING", content_type="image/jpeg",
                  byte_size=size, sha256=bytes(32), caption="hello", expire_time=store.now() + dt.timedelta(minutes=20))


@pytest.fixture
def sessions(db_engine):
    return session_factory(db_engine)


async def reserve(sessions, upload, allowed) -> bool:
    try:
        async with sessions.begin() as session:
            await store.reserve(session, upload, allowed)
    except ResourceExhausted as error:
        assert error.reason == "STORAGE_QUOTA_EXCEEDED"
        return False
    return True


async def numbers(sessions, group_id) -> tuple[int, int] | None:
    async with sessions() as session:
        album = await session.get(Album, group_id)
        return (album.used_bytes, album.reserved_bytes) if album else None


async def finish(sessions, upload_id, allowed=None, state=None, stored=None) -> None:
    async with sessions.begin() as session:
        album, upload = await store.lock_upload(session, upload_id)
        if state:
            await store.end(session, album, upload, state, "UPLOAD_MISMATCH" if state == "REJECTED" else None)
        else:
            await store.publish(session, album, upload, allowed or limits(), content_type="image/jpeg",
                                byte_size=stored or upload.byte_size, width=1, height=1)


async def test_only_what_is_stored_counts(sessions):
    """The file is smaller without its metadata. The whole reservation is given back."""
    group_id = uuid.uuid4()
    upload = new(group_id, 10_000)
    upload_id = upload.upload_id
    assert await reserve(sessions, upload, limits())
    await finish(sessions, upload_id, stored=9_000)
    assert await numbers(sessions, group_id) == (9_000, 0)


async def test_simultaneous_first_reservations_never_exceed_the_limit(sessions):
    group_id = uuid.uuid4()
    answers = await asyncio.gather(*(reserve(sessions, new(group_id), limits(70_000_000)) for _ in range(20)))
    assert answers.count(True) == 7
    assert await numbers(sessions, group_id) == (0, 70_000_000)


async def test_the_limit_is_reached_to_the_byte(sessions):
    group_id = uuid.uuid4()
    assert await reserve(sessions, new(group_id, 60), limits(100))
    assert not await reserve(sessions, new(group_id, 41), limits(100))
    assert await reserve(sessions, new(group_id, 40), limits(100))
    assert not await reserve(sessions, new(group_id, 1), limits(100))


async def test_a_refused_reservation_leaves_nothing(sessions):
    group_id, refused = uuid.uuid4(), new(uuid.uuid4(), 101)
    assert not await reserve(sessions, refused, limits(100))
    assert await numbers(sessions, group_id) is None
    async with sessions() as session:
        assert await session.get(Upload, refused.upload_id) is None


async def test_groups_do_not_share_a_quota(sessions):
    assert await reserve(sessions, new(uuid.uuid4(), 100), limits(100))
    assert await reserve(sessions, new(uuid.uuid4(), 100), limits(100))


@pytest.mark.parametrize("state", [UploadState.ABORTED, UploadState.EXPIRED, UploadState.REJECTED])
async def test_an_ended_upload_gives_its_reservation_back_once(sessions, state):
    upload = new(uuid.uuid4(), 100)
    await reserve(sessions, upload, limits())
    await finish(sessions, upload.upload_id, state=state)
    assert await numbers(sessions, upload.group_id) == (0, 0)
    with pytest.raises(ValueError):
        await finish(sessions, upload.upload_id, state=state)
    async with sessions() as session:
        assert (await session.get(Upload, upload.upload_id)).caption == ""


async def test_publishing_moves_reserved_to_used(sessions):
    upload = new(uuid.uuid4(), 100)
    await reserve(sessions, upload, limits())
    await finish(sessions, upload.upload_id)
    assert await numbers(sessions, upload.group_id) == (100, 0)


async def test_simultaneous_publications_respect_a_tightened_limit(sessions):
    group_id = uuid.uuid4()
    uploads = [new(group_id, 100) for _ in range(8)]
    for upload in uploads:
        assert await reserve(sessions, upload, limits())
    results = await asyncio.gather(*(finish(sessions, u.upload_id, limits(300)) for u in uploads), return_exceptions=True)
    assert [type(r) for r in results].count(type(None)) == 3
    assert all(r is None or r.reason == "STORAGE_QUOTA_EXCEEDED" for r in results)
    assert await numbers(sessions, group_id) == (300, 500)


async def test_publication_checks_the_current_file_limit(sessions):
    upload = new(uuid.uuid4(), 100)
    await reserve(sessions, upload, limits())
    with pytest.raises(FailedPrecondition) as refused:
        await finish(sessions, upload.upload_id, limits(file_bytes=99))
    assert refused.value.reason == "FILE_TOO_LARGE"
    assert await numbers(sessions, upload.group_id) == (0, 100)
