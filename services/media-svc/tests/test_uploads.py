"""From the reservation to the album: CreateUpload, CompleteUpload, AbortUpload (CU-076, 078, 079, 080, 083)."""
from __future__ import annotations

import asyncio
import dataclasses
import datetime as dt
import gc
import uuid
from contextlib import nullcontext

import pytest
from pictures import picture, png_bomb

from circleup.group.v1 import group_pb2 as g
from circleup.media.v1 import media_pb2 as m
from circleup_grpc import Unavailable
from media_svc import images, service
from media_svc.service import GRACE, MediaService


def abort(group_id, upload_id):
    return m.AbortUploadRequest(group_id=group_id, upload_id=upload_id)


async def test_a_photo_reaches_the_album_only_when_complete(world):
    group_id, (owner, member) = world.new_group()
    data = picture()
    created = await world.announce(member, group_id, data, caption="Beach")
    assert await world.usage(owner, group_id) == (0, len(data))
    left = created.upload.expire_time.ToDatetime(dt.timezone.utc) - dt.datetime.now(dt.timezone.utc)
    assert dt.timedelta(seconds=890) < left <= dt.timedelta(seconds=900)
    assert world.send(created.upload, data)[0] == 200
    assert await world.album(owner, group_id) == []
    photo = await world.complete(member, group_id, created.upload_id)
    assert (photo.status, photo.content_type, photo.byte_size, photo.width, photo.height, photo.caption) == (
        m.PHOTO_STATUS_READY, "image/jpeg", len(data), 640, 480, "Beach")
    assert photo.uploader_account_id == member and not photo.thumbnail_ready
    assert await world.album(owner, group_id) == [photo.photo_id]
    assert await world.usage(owner, group_id) == (len(data), 0)
    await world.books_balance(group_id)


async def test_completing_again_changes_nothing(world):
    group_id, (owner, member) = world.new_group()
    first = await world.share(member, group_id)
    assert await world.complete(member, group_id, first.photo_id) == first
    assert await world.album(owner, group_id) == [first.photo_id]
    assert await world.books_balance(group_id) == (first.byte_size, 0)


async def test_completing_at_the_same_time_publishes_once(world):
    group_id, (_, member) = world.new_group()
    data = picture()
    created = await world.announce(member, group_id, data)
    world.send(created.upload, data)
    photos = await asyncio.gather(*(world.complete(member, group_id, created.upload_id) for _ in range(4)))
    assert all(p == photos[0] for p in photos)
    assert await world.books_balance(group_id) == (len(data), 0)


async def test_repeats_of_one_completion_wait_for_it_without_taking_room(world, monkeypatch):
    """Otherwise an impatient client would keep the others out."""
    monkeypatch.setattr(images, "ROOM_WAIT_SECONDS", 0.3)
    group_id, (_, member) = world.new_group()
    data = picture()
    created = await world.announce(member, group_id, data)
    world.send(created.upload, data)
    read, reads = world.storage.read, []

    async def slow_read(name, limit):
        reads.append(name)
        await asyncio.sleep(1.5)  # longer than anyone waits for room
        return await read(name, limit)

    monkeypatch.setattr(world.storage, "read", slow_read)
    photos = await asyncio.gather(*(world.complete(member, group_id, created.upload_id) for _ in range(4)))
    assert len(reads) == 1 and all(p == photos[0] for p in photos)
    assert await world.books_balance(group_id) == (len(data), 0)


@pytest.mark.parametrize("ending", ["fails", "is cancelled", "takes too long"])
async def test_a_repeat_never_depends_on_how_the_first_one_ends(world, fails, monkeypatch, ending):
    group_id, (_, member, other) = world.new_group(3)
    data = picture()
    created = await world.announce(member, group_id, data)
    world.send(created.upload, data)
    turns, waiting = [], world.deps.group.authorize
    read, reached, go_on = world.storage.read, asyncio.Event(), asyncio.Event()

    async def first_read(name, limit):
        if reached.is_set():
            return await read(name, limit)
        reached.set()
        await go_on.wait()
        raise Unavailable("synthetic")

    async def authorize(*args):
        limits = await waiting(*args)
        turns.append(args[0])
        return limits

    monkeypatch.setattr(world.storage, "read", first_read)
    monkeypatch.setattr(world.deps.group, "authorize", authorize)
    if ending == "takes too long":
        monkeypatch.setattr(service, "REPEAT_WAIT_SECONDS", 0.5)

    first = asyncio.create_task(world.complete(member, group_id, created.upload_id))
    async with asyncio.timeout(20):
        await reached.wait()
    # Nobody gets a result through someone else's request: these are refused at once, while the first is still busy.
    with fails("NOT_FOUND"):
        await world.complete(other, group_id, created.upload_id)
    with pytest.raises(Exception, match="PERMISSION_DENIED|NOT_FOUND"):
        await world.complete(str(uuid.uuid4()), group_id, created.upload_id)
    assert not first.done()

    if ending == "takes too long":
        with fails("UNAVAILABLE"):
            await world.complete(member, group_id, created.upload_id)
        go_on.set()
        with fails("UNAVAILABLE"):
            await first
        assert (await world.complete(member, group_id, created.upload_id)).photo_id == created.upload_id
    else:
        before = len(turns)
        repeat = asyncio.create_task(world.complete(member, group_id, created.upload_id))
        async with asyncio.timeout(20):
            while len(turns) == before:  # the repeat has permission of its own before it waits
                await asyncio.sleep(0.02)
        assert not repeat.done()
        if ending == "fails":
            go_on.set()
            with fails("UNAVAILABLE"):
                await first
        else:
            first.cancel()
            with pytest.raises(asyncio.CancelledError):
                await first
        assert (await repeat).photo_id == created.upload_id
    assert await world.books_balance(group_id) == (len(data), 0)


async def test_nothing_is_remembered_about_finished_completions():
    media = MediaService(None)
    upload_id = uuid.uuid4()

    async def turn(ending: Exception | None = None):
        async with media._one_at_a_time(upload_id):
            assert len(media._completing) == 1
            await asyncio.sleep(0.01)
            if ending:
                raise ending

    await asyncio.gather(turn(), turn(RuntimeError("synthetic")), turn(), return_exceptions=True)
    running = [asyncio.create_task(turn()) for _ in range(2)]
    await asyncio.sleep(0)
    for task in running:
        task.cancel()
    await asyncio.gather(*running, return_exceptions=True)
    assert not media._completing


async def test_completing_at_the_same_time_in_several_replicas_publishes_once(world, monkeypatch):
    """Replicas share only the database, so here the requests do not wait for each other in the process."""
    monkeypatch.setattr(MediaService, "_one_at_a_time", lambda self, upload_id: nullcontext())
    monkeypatch.setattr(images, "ROOM_WAIT_SECONDS", 25.0)
    group_id, (_, member) = world.new_group()
    data = picture()
    created = await world.announce(member, group_id, data)
    world.send(created.upload, data)
    authorize, arrived, together = world.deps.group.authorize, [], asyncio.Event()
    write = world.storage.write

    async def written(*args):
        await write(*args)
        arrived.append(args)

    async def meet(*args):
        if len(arrived) == images.ORIGINALS_IN_MEMORY:
            together.set()
        if arrived:  # the second authorization, just before the database decides
            await together.wait()
        return await authorize(*args)

    monkeypatch.setattr(world.storage, "write", written)
    monkeypatch.setattr(world.deps.group, "authorize", meet)
    photos = await asyncio.gather(*(world.complete(member, group_id, created.upload_id) for _ in range(2)))
    assert len(arrived) == 2 and photos[0] == photos[1]
    assert await world.books_balance(group_id) == (len(data), 0)


async def test_many_completions_at_once_hold_few_photos_in_memory(world, monkeypatch):
    """Each photo may have 10 MB, and the container has 256. Whoever is refused can try again."""
    monkeypatch.setattr(images, "ROOM_WAIT_SECONDS", 0.3)
    group_id, (owner, member) = world.new_group()
    data = picture()
    uploads = [await world.announce(member, group_id, data) for _ in range(12)]
    for created in uploads:
        assert world.send(created.upload, data)[0] == 200
    read, write, held, most = world.storage.read, world.storage.write, set(), []

    async def counting_read(name, limit):
        held.add(name.split("/")[1])
        most.append(len(held))
        return await read(name, limit)

    async def counting_write(name, *rest):
        await write(name, *rest)
        held.discard(name.split("/")[1])

    monkeypatch.setattr(world.storage, "read", counting_read)
    monkeypatch.setattr(world.storage, "write", counting_write)
    answers = await asyncio.gather(*(world.complete(member, group_id, u.upload_id) for u in uploads), return_exceptions=True)
    refused = [u for u, a in zip(uploads, answers, strict=True) if isinstance(a, Exception)]
    assert max(most) <= images.ORIGINALS_IN_MEMORY
    assert 0 < len(refused) < len(uploads)
    assert {a.code().name for a in answers if isinstance(a, Exception)} == {"UNAVAILABLE"}
    assert await world.books_balance(group_id) == ((12 - len(refused)) * len(data), len(refused) * len(data))
    for created in refused:
        await world.complete(member, group_id, created.upload_id)
    assert len(await world.album(owner, group_id)) == 12
    assert await world.books_balance(group_id) == (12 * len(data), 0)


async def test_no_photo_is_held_after_its_room_is_given_back(world, monkeypatch):
    """Group or the database may be slow afterwards, and any number of requests may wait for them."""
    group_id, (_, member) = world.new_group()
    data, alive, waiting, go_on = picture(), [], [], asyncio.Event()

    class Tracked(bytes):
        def __del__(self):
            alive.remove(id(self))

    inspect, authorize, seen = world.deps.images.inspect, world.deps.group.authorize, []

    async def tracked_inspect(raw):
        image = await inspect(raw)
        cleaned = Tracked(image.data)
        alive.append(id(cleaned))
        return dataclasses.replace(image, data=cleaned)

    async def slow_authorize(*args):
        request = asyncio.current_task()
        if request in seen:  # the second time, after the photo has been stored
            waiting.append(request)
            await go_on.wait()
        seen.append(request)
        return await authorize(*args)

    uploads = [await world.announce(member, group_id, data) for _ in range(4)]
    for created in uploads:
        assert world.send(created.upload, data)[0] == 200
    monkeypatch.setattr(world.deps.images, "inspect", tracked_inspect)
    monkeypatch.setattr(world.deps.group, "authorize", slow_authorize)
    calls = []
    for number, created in enumerate(uploads, 1):
        calls.append(asyncio.create_task(world.complete(member, group_id, created.upload_id)))
        async with asyncio.timeout(25):
            while len(waiting) < number:
                await asyncio.sleep(0.02)
        gc.collect()
        assert alive == []
    go_on.set()
    assert {p.photo_id for p in await asyncio.gather(*calls)} == {u.upload_id for u in uploads}


async def test_room_is_given_back_however_a_completion_ends(world, fails, monkeypatch):
    monkeypatch.setattr(images, "ROOM_WAIT_SECONDS", 0.5)
    group_id, (_, member) = world.new_group()
    good, bad = picture(), b"not an image"

    async def uploaded(data: bytes) -> str:
        created = await world.announce(member, group_id, data)
        assert world.send(created.upload, data)[0] == 200
        return created.upload_id

    async def all_free() -> None:
        async with asyncio.timeout(10):
            while world.deps.images._room._value != images.ORIGINALS_IN_MEMORY:
                await asyncio.sleep(0.05)

    async def unavailable(*args):
        raise Unavailable("synthetic")

    async def broken(*args):
        raise RuntimeError("synthetic")

    async def endless(*args):
        reached.set()
        await asyncio.sleep(3600)

    with fails("FAILED_PRECONDITION", "UNSUPPORTED_IMAGE_TYPE"):
        await world.complete(member, group_id, await uploaded(bad))
    await all_free()
    with fails("FAILED_PRECONDITION", "UPLOAD_MISMATCH"):  # nothing was uploaded
        await world.complete(member, group_id, (await world.announce(member, group_id, good)).upload_id)
    await all_free()

    upload_id = await uploaded(good)
    for target, name, failure, code in (
            (world.storage, "read", unavailable, "UNAVAILABLE"), (world.storage, "write", unavailable, "UNAVAILABLE"),
            (world.deps.images, "inspect", broken, "INTERNAL")):
        with monkeypatch.context() as patch:
            patch.setattr(target, name, failure)
            with fails(code):
                await world.complete(member, group_id, upload_id)
        await all_free()

    for target, name in ((world.storage, "read"), (world.deps.images, "inspect"), (world.storage, "write")):
        reached = asyncio.Event()
        with monkeypatch.context() as patch:
            patch.setattr(target, name, endless)
            call = asyncio.create_task(world.complete(member, group_id, upload_id))
            async with asyncio.timeout(20):
                await reached.wait()
            assert world.deps.images._room._value == images.ORIGINALS_IN_MEMORY - 1
            call.cancel()  # the client goes away; a deadline that passes ends the call in the same way
            with pytest.raises(asyncio.CancelledError):
                await call
            await all_free()
    assert (await world.complete(member, group_id, upload_id)).photo_id == upload_id


@pytest.mark.parametrize(("data", "announced", "reason"), [
    (picture("PNG"), "image/jpeg", "UPLOAD_MISMATCH"),
    (picture("JPEG"), "image/webp", "UPLOAD_MISMATCH"),
    (b"<script>alert(1)</script>", "image/png", "UNSUPPORTED_IMAGE_TYPE"),
    (picture("GIF", mode="P"), "image/png", "UNSUPPORTED_IMAGE_TYPE"),
    (picture("JPEG")[:-3000], "image/jpeg", "UNSUPPORTED_IMAGE_TYPE"),
    (png_bomb(12_000, 12_000), "image/png", "UNSUPPORTED_IMAGE_TYPE"),
], ids=["png-as-jpeg", "jpeg-as-webp", "script", "gif", "cut", "bomb"])
async def test_the_stored_bytes_decide_not_the_announcement(world, fails, data, announced, reason):
    group_id, (owner, member) = world.new_group()
    created = await world.announce(member, group_id, data, content_type=announced)
    assert world.send(created.upload, data)[0] == 200
    for _ in range(2):  # refused for good, with the same answer
        with fails("FAILED_PRECONDITION", reason):
            await world.complete(member, group_id, created.upload_id)
    assert await world.album(owner, group_id) == []
    assert await world.books_balance(group_id) == (0, 0)
    await world.run_jobs()
    assert await world.stored(created.upload_id) == set()


async def test_bytes_that_are_not_the_announced_ones_are_refused(world, fails):
    """Storage already refuses them. This is Media's own check, should storage ever fail to."""
    group_id, (_, member) = world.new_group()
    created = await world.announce(member, group_id, picture())
    await world.storage.write(f"incoming/{created.upload_id}", picture(size=(700, 500)), "image/jpeg")
    with fails("FAILED_PRECONDITION", "UPLOAD_MISMATCH"):
        await world.complete(member, group_id, created.upload_id)


async def test_completing_before_the_upload_may_be_repeated(world, fails):
    group_id, (_, member) = world.new_group()
    data = picture()
    created = await world.announce(member, group_id, data)
    with fails("FAILED_PRECONDITION", "UPLOAD_MISMATCH"):
        await world.complete(member, group_id, created.upload_id)
    assert await world.books_balance(group_id) == (0, len(data))
    world.send(created.upload, data)
    assert (await world.complete(member, group_id, created.upload_id)).photo_id


@pytest.mark.parametrize(("values", "reason"), [
    ({"byte_size": 0}, None), ({"byte_size": -1}, None), ({"byte_size": 10_000_001}, "FILE_TOO_LARGE"),
    ({"sha256": "A" * 64}, None), ({"sha256": "ab"}, None), ({"caption": "x" * 501}, None), ({"caption": "\x00"}, None),
    ({"content_type": "image/gif"}, "UNSUPPORTED_IMAGE_TYPE"), ({"content_type": "image/svg+xml"}, "UNSUPPORTED_IMAGE_TYPE"),
    ({"content_type": ""}, "UNSUPPORTED_IMAGE_TYPE"),
])
async def test_impossible_announcements(world, fails, values, reason):
    group_id, (_, member) = world.new_group()
    with fails("INVALID_ARGUMENT", reason):
        await world.announce(member, group_id, b"x", **values)


async def test_exactly_ten_million_bytes_are_allowed(world):
    group_id, (_, member) = world.new_group()
    assert (await world.announce(member, group_id, b"x", byte_size=10_000_000)).upload_id


async def test_a_group_may_only_tighten_the_limits(world, fails):
    group_id, (_, member) = world.new_group()
    rules = world.group.groups[group_id].rules
    rules.maximum_image_bytes, rules.group_storage_bytes = 50_000_000, 5_000_000_000
    with fails("INVALID_ARGUMENT", "FILE_TOO_LARGE"):
        await world.announce(member, group_id, b"x", byte_size=10_000_001)
    usage = await world.call(member, "GetStorageUsage", m.GetStorageUsageRequest(group_id=group_id))
    assert usage.limit_bytes == 1_000_000_000
    rules.maximum_image_bytes = 100
    with fails("INVALID_ARGUMENT", "FILE_TOO_LARGE"):
        await world.announce(member, group_id, b"x", byte_size=101)
    del rules.accepted_image_types[:]
    rules.accepted_image_types.append(g.IMAGE_TYPE_PNG)
    with fails("INVALID_ARGUMENT", "UNSUPPORTED_IMAGE_TYPE"):
        await world.announce(member, group_id, b"x")


async def test_simultaneous_requests_never_reserve_more_than_the_limit(world):
    group_id, (_, member) = world.new_group()
    world.group.groups[group_id].rules.group_storage_bytes = 35_000_000
    answers = await asyncio.gather(*(world.announce(member, group_id, b"x", byte_size=10_000_000) for _ in range(10)),
                                   return_exceptions=True)
    assert sum(isinstance(a, m.CreateUploadResponse) for a in answers) == 3
    assert all("photo storage is full" in str(a) for a in answers if isinstance(a, Exception))
    assert await world.books_balance(group_id) == (0, 30_000_000)


@pytest.mark.parametrize(("change", "code", "reason"), [
    (lambda group, member: group.members.remove(member), "PERMISSION_DENIED", "NOT_A_MEMBER"),
    (lambda group, member: setattr(group, "active", False), "FAILED_PRECONDITION", "GROUP_NOT_ACTIVE"),
    (lambda group, member: setattr(group.rules, "images_enabled", False), "FAILED_PRECONDITION", "FEATURE_DISABLED"),
    (lambda group, member: setattr(group.rules, "maximum_image_bytes", 10), "FAILED_PRECONDITION", "FILE_TOO_LARGE"),
    (lambda group, member: setattr(group.rules, "group_storage_bytes", 10), "RESOURCE_EXHAUSTED", "STORAGE_QUOTA_EXCEEDED"),
    (lambda group, member: group.rules.accepted_image_types.remove(g.IMAGE_TYPE_JPEG), "FAILED_PRECONDITION",
     "UNSUPPORTED_IMAGE_TYPE"),
], ids=["removed", "restricted", "switched-off", "file-limit", "quota", "type"])
@pytest.mark.parametrize("during", [False, True], ids=["before", "while-checking"])
async def test_what_changed_since_the_reservation_counts(world, fails, change, code, reason, during):
    group_id, (owner, member) = world.new_group()
    data, group = picture(), world.group.groups[group_id]
    created = await world.announce(member, group_id, data)
    world.send(created.upload, data)
    if during:
        async def later():
            change(group, member)
        world.group.meanwhile = later
    else:
        change(group, member)
    with fails(code, reason):
        await world.complete(member, group_id, created.upload_id)
    assert await world.books_balance(group_id) == (0, len(data))
    group.rules.images_enabled = True
    assert await world.album(owner, group_id) == []


async def test_only_the_uploader_completes_or_aborts(world, fails):
    group_id, (owner, member) = world.new_group()
    other_group, (stranger, _) = world.new_group()
    created = await world.announce(member, group_id, b"x")
    for account_id, place, code, reason in ((owner, group_id, "NOT_FOUND", None), (stranger, other_group, "NOT_FOUND", None),
                                            (stranger, group_id, "PERMISSION_DENIED", "NOT_A_MEMBER")):
        with fails(code, reason):
            await world.complete(account_id, place, created.upload_id)
        with fails(code, reason):
            await world.call(account_id, "AbortUpload", abort(place, created.upload_id))
    for unknown in ("", "x", str(uuid.uuid4())):
        with fails("NOT_FOUND"):
            await world.complete(member, group_id, unknown)


async def test_aborting_frees_the_quota_even_in_a_restricted_group(world, fails):
    group_id, (_, member) = world.new_group()
    data = picture()
    created = await world.announce(member, group_id, data)
    world.send(created.upload, data)
    world.group.groups[group_id].active = False
    for _ in range(2):
        await world.call(member, "AbortUpload", abort(group_id, created.upload_id))
        assert await world.books_balance(group_id) == (0, 0)
    world.group.groups[group_id].active = True
    with fails("FAILED_PRECONDITION"):
        await world.complete(member, group_id, created.upload_id)
    await world.run_jobs()
    assert await world.stored(created.upload_id) == set()


async def test_a_photo_cannot_be_aborted(world, fails):
    group_id, (_, member) = world.new_group()
    photo = await world.share(member, group_id)
    with fails("FAILED_PRECONDITION"):
        await world.call(member, "AbortUpload", abort(group_id, photo.photo_id))
    assert await world.album(member, group_id) == [photo.photo_id]


async def test_a_reservation_that_is_over_cannot_be_completed(world, fails):
    """Also when its job has not run yet."""
    group_id, (_, member) = world.new_group()
    data = picture()
    created = await world.announce(member, group_id, data)
    world.send(created.upload, data)
    await world.later(created.upload_id, dt.timedelta(seconds=901) + GRACE)
    with fails("FAILED_PRECONDITION"):
        await world.complete(member, group_id, created.upload_id)


async def test_without_group_nothing_is_allowed(world, fails):
    group_id, (_, member) = world.new_group()
    photo = await world.share(member, group_id)
    created = await world.announce(member, group_id, b"x")
    world.group.down = True
    for method, request in (
            ("CreateUpload", m.CreateUploadRequest(group_id=group_id, content_type="image/png", byte_size=1, sha256="a" * 64)),
            ("CompleteUpload", m.CompleteUploadRequest(group_id=group_id, upload_id=created.upload_id)),
            ("AbortUpload", abort(group_id, created.upload_id)),
            ("ListPhotos", m.ListPhotosRequest(group_id=group_id)),
            ("GetPhoto", m.GetPhotoRequest(group_id=group_id, photo_id=photo.photo_id)),
            ("CreateDownloadUrl", m.CreateDownloadUrlRequest(group_id=group_id, photo_id=photo.photo_id, variant=1)),
            ("DeletePhoto", m.DeletePhotoRequest(group_id=group_id, photo_id=photo.photo_id)),
            ("GetStorageUsage", m.GetStorageUsageRequest(group_id=group_id)),
            ("ViewReportedPhoto", m.ViewReportedPhotoRequest(report_id="r")),
            ("DeleteReportedPhoto", m.DeleteReportedPhotoRequest(report_id="r", reason="spam"))):
        with fails("UNAVAILABLE"):
            await world.call(member, method, request)
    world.group.down = False
    assert await world.album(member, group_id) == [photo.photo_id]
