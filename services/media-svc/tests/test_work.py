"""Thumbnails and cleanup as timed jobs (CU-081, CU-082, CU-084)."""
from __future__ import annotations

import datetime as dt
import io
import uuid

import pytest
from pictures import picture
from PIL import Image

from circleup.media.v1 import media_pb2 as m
from circleup_events import JobRunner
from circleup_grpc import Unavailable
from media_svc import images, store
from media_svc.config import MAXIMUM_UPLOAD_SECONDS
from media_svc.models import Photo, Upload, jobs
from media_svc.service import GRACE

OVER = dt.timedelta(seconds=MAXIMUM_UPLOAD_SECONDS + 1) + GRACE


async def get(world, account_id, group_id, photo_id) -> m.Photo:
    return (await world.call(account_id, "GetPhoto", m.GetPhotoRequest(group_id=group_id, photo_id=photo_id))).photo


async def now_due(world, name, key) -> None:
    """Do not wait for the delay after a failure."""
    async with world.sessions.begin() as session:
        await session.execute(jobs.table.update().where(jobs.table.c.name == name, jobs.table.c.key == key).values(
            next_attempt_time=store.now() - dt.timedelta(seconds=1)))


@pytest.mark.parametrize("kind", ["JPEG", "PNG", "WEBP"])
async def test_a_thumbnail_appears_and_does_not_count(world, kind):
    group_id, (_, member) = world.new_group()
    data = picture(kind, (1000, 500))
    photo = await world.share(member, group_id, data, content_type=f"image/{kind.lower()}")
    await world.run_jobs()
    assert (await get(world, member, group_id, photo.photo_id)).thumbnail_ready
    small = await world.storage.read(f"thumbnails/{photo.photo_id}", 1_000_000)
    assert Image.open(io.BytesIO(small)).size == (512, 256)
    assert await world.books_balance(group_id) == (len(data), 0)
    assert await world.stored(photo.photo_id) == {"photo", "thumbnail"}  # the upload itself is gone


async def test_a_failed_thumbnail_does_not_hide_the_photo_and_is_tried_again(world, monkeypatch):
    group_id, (owner, member) = world.new_group()
    photo = await world.share(member, group_id)

    async def broken(data):
        raise RuntimeError("synthetic")

    with monkeypatch.context() as patch:
        patch.setattr(world.deps.images, "thumbnail", broken)
        await world.run_jobs()
    assert await world.album(owner, group_id) == [photo.photo_id]
    assert not (await get(world, owner, group_id, photo.photo_id)).thumbnail_ready
    job = await world.job(store.MAKE_THUMBNAIL, photo.photo_id)
    assert job.attempts == 1 and job.finish_time is None
    await now_due(world, store.MAKE_THUMBNAIL, photo.photo_id)
    await world.run_jobs()
    assert (await get(world, owner, group_id, photo.photo_id)).thumbnail_ready


async def test_a_thumbnail_waits_while_there_is_no_room_and_is_never_given_up(world, monkeypatch):
    monkeypatch.setattr(images, "ROOM_WAIT_SECONDS", 0.05)
    group_id, (_, member) = world.new_group()
    photo = await world.share(member, group_id)
    async with world.deps.images.room(), world.deps.images.room():
        for attempt in range(1, 9):  # more often than the shared job code needs to report an error
            await now_due(world, store.MAKE_THUMBNAIL, photo.photo_id)
            await world.run_jobs()
            job = await world.job(store.MAKE_THUMBNAIL, photo.photo_id)
            assert job.finish_time is None and job.attempts == attempt
    assert not (await get(world, member, group_id, photo.photo_id)).thumbnail_ready
    await now_due(world, store.MAKE_THUMBNAIL, photo.photo_id)
    await world.run_jobs()
    assert (await get(world, member, group_id, photo.photo_id)).thumbnail_ready


async def test_a_thumbnail_is_made_once(world, monkeypatch):
    group_id, (_, member) = world.new_group()
    photo = await world.share(member, group_id)
    real, made = world.deps.images.thumbnail, []

    async def counting(data):
        made.append(1)
        return await real(data)

    monkeypatch.setattr(world.deps.images, "thumbnail", counting)
    await world.run_jobs()
    await world.run_jobs()
    assert made == [1]
    async with world.sessions.begin() as session:  # a repeated run, as after a crash, finds it done
        await world.work.make_thumbnail(session, await world.job(store.MAKE_THUMBNAIL, photo.photo_id))
    assert made == [1]


async def test_an_interrupted_job_runs_again_after_a_restart(world, monkeypatch):
    """The process ends after the thumbnail was stored, before the job was marked as done."""
    group_id, (_, member) = world.new_group()
    photo = await world.share(member, group_id)
    handlers = dict(world.work.handlers())

    class Crash(BaseException):
        pass

    async def crash(session, job):
        await world.work.make_thumbnail(session, job)
        raise Crash

    runner = JobRunner(jobs, world.sessions, {store.MAKE_THUMBNAIL: crash})
    with pytest.raises(Crash):
        while await runner.run_next():
            pass
    assert "thumbnail" in await world.stored(photo.photo_id)
    assert not (await get(world, member, group_id, photo.photo_id)).thumbnail_ready
    restarted = JobRunner(jobs, world.sessions, handlers)
    while await restarted.run_next():
        pass
    assert (await get(world, member, group_id, photo.photo_id)).thumbnail_ready


async def test_deleting_while_the_thumbnail_is_made_leaves_no_object(world, monkeypatch):
    group_id, (_, member) = world.new_group()
    photo = await world.share(member, group_id)
    real = world.deps.images.thumbnail

    async def slow(data):
        await world.call(member, "DeletePhoto", m.DeletePhotoRequest(group_id=group_id, photo_id=photo.photo_id))
        return await real(data)

    monkeypatch.setattr(world.deps.images, "thumbnail", slow)
    await world.run_jobs()
    assert await world.stored(photo.photo_id) == set()


async def test_an_expired_reservation_gives_its_quota_back_and_its_object_goes(world):
    group_id, (_, member) = world.new_group()
    data = picture()
    created = await world.announce(member, group_id, data)
    world.send(created.upload, data)
    await world.run_jobs()
    assert await world.books_balance(group_id) == (0, len(data))  # not before its time
    assert await world.stored(created.upload_id) == {"incoming"}
    await world.later(created.upload_id, OVER)
    await world.run_jobs()
    assert await world.books_balance(group_id) == (0, 0)
    assert await world.stored(created.upload_id) == set()


async def test_the_quota_is_free_even_while_storage_is_down(world, monkeypatch):
    group_id, (_, member) = world.new_group()
    data = picture()
    created = await world.announce(member, group_id, data)
    world.send(created.upload, data)
    await world.later(created.upload_id, OVER)

    async def down(*names):
        raise Unavailable("synthetic")

    with monkeypatch.context() as patch:
        patch.setattr(type(world.storage), "delete", lambda self, *names: down())
        await world.run_jobs()
    assert await world.books_balance(group_id) == (0, 0)
    assert await world.stored(created.upload_id) == {"incoming"}
    await now_due(world, store.CLEAR_UPLOAD, f"{created.upload_id}:ended")
    await world.run_jobs()
    assert await world.stored(created.upload_id) == set()


@pytest.mark.parametrize("end", ["abort", "expire"])
async def test_an_upload_that_arrives_after_the_end_is_deleted_too(world, end):
    """The link still works for a while after its reservation was given back."""
    group_id, (_, member) = world.new_group()
    data = picture()
    created = await world.announce(member, group_id, data)
    if end == "abort":
        await world.call(member, "AbortUpload", m.AbortUploadRequest(group_id=group_id, upload_id=created.upload_id))
    else:
        await world.later(created.upload_id, OVER)
    await world.run_jobs()
    assert world.send(created.upload, data)[0] == 200
    await world.later(created.upload_id, OVER + store.LATE)
    await world.run_jobs()
    assert await world.stored(created.upload_id) == set()
    async with world.sessions() as session:
        assert await session.get(Upload, uuid.UUID(created.upload_id)) is None
    assert await world.books_balance(group_id) == (0, 0)


async def test_checked_bytes_that_were_not_published_are_deleted(world, fails):
    group_id, (_, member) = world.new_group()
    data = picture()
    created = await world.announce(member, group_id, data)
    world.send(created.upload, data)

    async def tighten():
        world.group.groups[group_id].rules.group_storage_bytes = 1

    world.group.meanwhile = tighten
    with fails("RESOURCE_EXHAUSTED", "STORAGE_QUOTA_EXCEEDED"):
        await world.complete(member, group_id, created.upload_id)
    assert "photo" in await world.stored(created.upload_id)
    await world.later(created.upload_id, OVER)
    await world.run_jobs()
    assert await world.stored(created.upload_id) == set()


async def test_the_last_cleanup_keeps_a_published_photo(world):
    group_id, (_, member) = world.new_group()
    data = picture()
    created = await world.announce(member, group_id, data)
    world.send(created.upload, data)
    photo = await world.complete(member, group_id, created.upload_id)
    await world.run_jobs()
    assert world.send(created.upload, data)[0] == 200  # the link takes the bytes once more, into nothing
    await world.later(created.upload_id, OVER + store.LATE)
    await world.run_jobs()
    assert await world.stored(photo.photo_id) == {"photo", "thumbnail"}
    assert await world.complete(member, group_id, photo.photo_id) == await get(world, member, group_id, photo.photo_id)


async def test_the_books_balance_after_a_mixed_history(world):
    group_id, (owner, member) = world.new_group()
    photos = [await world.share(member, group_id, picture(size=(50 + i, 50))) for i in range(4)]
    await world.call(member, "DeletePhoto", m.DeletePhotoRequest(group_id=group_id, photo_id=photos[0].photo_id))
    await world.call(owner, "DeletePhoto", m.DeletePhotoRequest(group_id=group_id, photo_id=photos[1].photo_id))
    aborted, expired, pending = [await world.announce(member, group_id, b"x", byte_size=n) for n in (100, 200, 300)]
    await world.call(member, "AbortUpload", m.AbortUploadRequest(group_id=group_id, upload_id=aborted.upload_id))
    await world.later(expired.upload_id, OVER)
    await world.run_jobs()
    assert await world.books_balance(group_id) == (photos[2].byte_size + photos[3].byte_size, 300)
    async with world.sessions() as session:
        assert (await session.get(Photo, uuid.UUID(photos[2].photo_id))).thumbnail_time
    assert pending.upload_id
