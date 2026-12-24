"""From the reservation to the album: CreateUpload, CompleteUpload, AbortUpload (CU-076, 078, 079, 080, 083)."""
from __future__ import annotations

import asyncio
import datetime as dt
import uuid

import pytest
from pictures import picture, png_bomb

from circleup.group.v1 import group_pb2 as g
from circleup.media.v1 import media_pb2 as m
from media_svc.service import GRACE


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
