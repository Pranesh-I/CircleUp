"""Viewing, downloading and deleting photos, and one reported photo (CU-078, CU-080, CU-083, CU-084)."""
from __future__ import annotations

import datetime as dt
import uuid
from urllib.parse import parse_qs, urlsplit

import pytest
from google.protobuf.timestamp_pb2 import Timestamp
from pictures import picture, private_picture

from circleup.common.v1 import audit_pb2
from circleup.media.v1 import media_pb2 as m
from media_svc.service import MediaService


def download(group_id, photo_id, variant=m.PHOTO_VARIANT_ORIGINAL):
    return m.CreateDownloadUrlRequest(group_id=group_id, photo_id=photo_id, variant=variant)


def delete(group_id, photo_id):
    return m.DeletePhotoRequest(group_id=group_id, photo_id=photo_id)


async def test_another_member_downloads_the_same_bytes(world):
    group_id, (owner, member) = world.new_group()
    data = picture("PNG")
    photo = await world.share(member, group_id, data, content_type="image/png")
    before = dt.datetime.now(dt.timezone.utc)
    link = (await world.call(owner, "CreateDownloadUrl", download(group_id, photo.photo_id))).download
    assert link.expire_time.ToDatetime(dt.timezone.utc) <= dt.datetime.now(dt.timezone.utc) + dt.timedelta(seconds=60)
    assert link.expire_time.ToDatetime(dt.timezone.utc) >= before + dt.timedelta(seconds=50)
    assert world.send(link) == (200, data)


@pytest.mark.parametrize("kind", ["JPEG", "PNG", "WEBP"])
async def test_the_downloaded_original_does_not_say_where_it_was_taken(world, kind):
    group_id, (owner, member) = world.new_group()
    data = private_picture(kind, 6)
    assert b"GPSLatitude" in data
    photo = await world.share(member, group_id, data, content_type=f"image/{kind.lower()}")
    status, received = world.send((await world.call(owner, "CreateDownloadUrl", download(group_id, photo.photo_id))).download)
    assert status == 200 and b"GPSLatitude" not in received and b"secret" not in received
    assert (photo.width, photo.height) == (480, 640)
    # What is recorded and counted is what is stored.
    assert photo.byte_size == len(received) < len(data)
    assert await world.usage(owner, group_id) == (len(received), 0)
    assert await world.books_balance(group_id) == (len(received), 0)
    await world.run_jobs()  # makes the thumbnail and removes the raw upload, which still had everything in it
    assert await world.stored(photo.photo_id) == {"photo", "thumbnail"}


async def test_a_link_ends_60_seconds_after_the_check_however_long_the_rest_took(world, monkeypatch):
    """Group's answer arrives, then 20 seconds pass before the link is signed."""
    group_id, (_, member) = world.new_group()
    photo = await world.share(member, group_id)
    real, checked = MediaService._download, []

    async def slow(self, name, at):
        checked.append(at - dt.timedelta(seconds=20))
        return await real(self, name, checked[0])

    monkeypatch.setattr(MediaService, "_download", slow)
    link = (await world.call(member, "CreateDownloadUrl", download(group_id, photo.photo_id))).download
    assert 35 <= int(parse_qs(urlsplit(link.url).query)["X-Amz-Expires"][0]) <= 40
    assert link.expire_time.ToDatetime(dt.timezone.utc) <= checked[0] + dt.timedelta(seconds=60)


async def test_no_link_if_the_check_is_too_old(world, fails, monkeypatch):
    group_id, (_, member) = world.new_group()
    photo = await world.share(member, group_id)
    real = MediaService._download
    monkeypatch.setattr(MediaService, "_download", lambda self, name, at: real(self, name, at - dt.timedelta(seconds=60)))
    with fails("UNAVAILABLE"):
        await world.call(member, "CreateDownloadUrl", download(group_id, photo.photo_id))


async def test_the_thumbnail_has_a_link_once_it_exists(world, fails):
    group_id, (_, member) = world.new_group()
    photo = await world.share(member, group_id)
    with fails("FAILED_PRECONDITION"):
        await world.call(member, "CreateDownloadUrl", download(group_id, photo.photo_id, m.PHOTO_VARIANT_THUMBNAIL))
    await world.run_jobs()
    link = (await world.call(member, "CreateDownloadUrl", download(group_id, photo.photo_id, m.PHOTO_VARIANT_THUMBNAIL))).download
    assert world.send(link)[1].startswith(b"\xff\xd8")
    with fails("INVALID_ARGUMENT"):
        await world.call(member, "CreateDownloadUrl", download(group_id, photo.photo_id, 0))


async def test_a_photo_exists_only_in_its_own_group(world, fails):
    group_id, (owner, member) = world.new_group()
    other_group, (stranger, _) = world.new_group()
    photo = await world.share(member, group_id)
    for method, request in (("GetPhoto", m.GetPhotoRequest), ("CreateDownloadUrl", m.CreateDownloadUrlRequest),
                            ("DeletePhoto", m.DeletePhotoRequest)):
        extra = {"variant": 1} if method == "CreateDownloadUrl" else {}
        with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
            await world.call(stranger, method, request(group_id=group_id, photo_id=photo.photo_id, **extra))
        for unknown in (photo.photo_id, "x", str(uuid.uuid4())):
            with fails("NOT_FOUND"):
                await world.call(stranger, method, request(group_id=other_group, photo_id=unknown, **extra))
        with fails("UNAUTHENTICATED"):
            await world.call(None, method, request(group_id=group_id, photo_id=photo.photo_id, **extra))
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await world.album(stranger, group_id)
    assert await world.album(owner, group_id) == [photo.photo_id]


async def test_a_former_member_loses_access_at_once(world, fails):
    group_id, (owner, member) = world.new_group()
    photo = await world.share(member, group_id)
    world.group.groups[group_id].members.remove(member)
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await world.call(member, "CreateDownloadUrl", download(group_id, photo.photo_id))
    assert await world.album(owner, group_id) == [photo.photo_id]


async def test_pages_newest_first(world, fails):
    group_id, (_, member) = world.new_group()
    photos = [(await world.share(member, group_id, picture(size=(20 + i, 20)))).photo_id for i in range(5)]
    seen, token = [], ""
    while True:
        reply = await world.call(member, "ListPhotos", m.ListPhotosRequest(group_id=group_id, page_size=2, page_token=token))
        seen.append([p.photo_id for p in reply.photos])
        token = reply.next_page_token
        if not token:
            break
    assert [len(p) for p in seen] == [2, 2, 1] and sum(seen, []) == photos[::-1]
    with fails("INVALID_ARGUMENT"):
        await world.call(member, "ListPhotos", m.ListPhotosRequest(group_id=group_id, page_token="x"))


async def test_photos_of_one_period_only(world, fails):
    group_id, (_, member) = world.new_group()
    first, second, third = [await world.share(member, group_id, picture(size=(20 + i, 20))) for i in range(3)]

    async def listed(**values) -> list[str]:
        return [p.photo_id for p in (await world.call(
            member, "ListPhotos", m.ListPhotosRequest(group_id=group_id, **values))).photos]

    assert await listed(create_after=second.create_time) == [third.photo_id, second.photo_id]
    assert await listed(create_before=second.create_time) == [first.photo_id]
    assert await listed(create_after=second.create_time, create_before=third.create_time) == [second.photo_id]
    with fails("INVALID_ARGUMENT"):
        await listed(create_before=Timestamp(seconds=10**15))


async def test_deleting_ones_own_photo_is_not_audited(world, fails):
    group_id, (_, member) = world.new_group()
    photo = await world.share(member, group_id)
    await world.run_jobs()
    assert await world.stored(photo.photo_id) == {"photo", "thumbnail"}
    await world.call(member, "DeletePhoto", delete(group_id, photo.photo_id))
    assert await world.books_balance(group_id) == (0, 0)
    assert await world.audits(photo.photo_id) == []
    await world.run_jobs()
    assert await world.stored(photo.photo_id) == set()
    for method, request in (
            ("DeletePhoto", delete(group_id, photo.photo_id)),
            ("CompleteUpload", m.CompleteUploadRequest(group_id=group_id, upload_id=photo.photo_id))):
        with fails("NOT_FOUND"):
            await world.call(member, method, request)


async def test_the_owner_deletes_any_photo_and_that_is_audited(world):
    group_id, (owner, member) = world.new_group()
    photo, own = await world.share(member, group_id), await world.share(owner, group_id)
    await world.call(owner, "DeletePhoto", delete(group_id, photo.photo_id))
    await world.call(owner, "DeletePhoto", delete(group_id, own.photo_id))
    (event,) = await world.audits(photo.photo_id)
    assert (event.operation, event.actor_account_id, event.group_id, event.reason, list(event.organization_ids)) == (
        audit_pb2.AUDIT_OPERATION_PHOTO_DELETED_BY_OWNER, owner, group_id, "", [])
    assert await world.audits(own.photo_id) == []


async def test_a_member_cannot_delete_anothers_photo(world, fails):
    group_id, (owner, member, other) = world.new_group(3)
    photo = await world.share(member, group_id)
    with fails("PERMISSION_DENIED"):
        await world.call(other, "DeletePhoto", delete(group_id, photo.photo_id))
    assert await world.album(owner, group_id) == [photo.photo_id]


async def test_without_the_audit_event_the_owner_deletes_nothing(world, fails, monkeypatch):
    group_id, (owner, member) = world.new_group()
    photo = await world.share(member, group_id)
    monkeypatch.setattr("media_svc.service.messaging.publish", _broken)
    with fails("INTERNAL"):
        await world.call(owner, "DeletePhoto", delete(group_id, photo.photo_id))
    assert await world.album(owner, group_id) == [photo.photo_id]
    assert await world.books_balance(group_id) == (photo.byte_size, 0)
    assert await world.job("delete_photo", photo.photo_id) is None


async def _broken(*args):
    raise RuntimeError("the audit event cannot be stored")


# --- Reported photos --------------------------------------------------------------------------------------


def view(report_id):
    return m.ViewReportedPhotoRequest(report_id=report_id)


async def test_an_administrator_sees_only_the_reported_photo_and_each_view_is_audited(world):
    group_id, (_, member) = world.new_group()
    data = picture()
    photo = await world.share(member, group_id, data)
    report_id, administrator = world.new_report(group_id, photo.photo_id, "org-1")
    for count in (1, 2):
        reply = await world.call(administrator, "ViewReportedPhoto", view(report_id))
        assert reply.photo.photo_id == photo.photo_id and world.send(reply.download) == (200, data)
        events = await world.audits(photo.photo_id)
        assert len(events) == count
    assert (events[0].operation, events[0].actor_account_id, events[0].report_id, list(events[0].organization_ids),
            events[0].group_id) == (audit_pb2.AUDIT_OPERATION_REPORTED_PHOTO_VIEWED, administrator, report_id, ["org-1"], "")


async def test_no_link_after_the_report_closes(world, fails):
    group_id, (_, member) = world.new_group()
    photo = await world.share(member, group_id)
    report_id, administrator = world.new_report(group_id, photo.photo_id)
    world.group.reports[report_id].open = False
    with fails("FAILED_PRECONDITION", "REPORT_NOT_OPEN"):
        await world.call(administrator, "ViewReportedPhoto", view(report_id))
    with fails("FAILED_PRECONDITION", "REPORT_NOT_OPEN"):
        await world.call(administrator, "DeleteReportedPhoto", m.DeleteReportedPhotoRequest(report_id=report_id, reason="x"))
    with fails("PERMISSION_DENIED"):
        await world.call(member, "ViewReportedPhoto", view(report_id))
    assert await world.audits(photo.photo_id) == []


async def test_no_link_without_its_audit_event(world, fails, monkeypatch):
    group_id, (_, member) = world.new_group()
    photo = await world.share(member, group_id)
    report_id, administrator = world.new_report(group_id, photo.photo_id)
    monkeypatch.setattr("media_svc.service.messaging.publish", _broken)
    with fails("INTERNAL"):
        await world.call(administrator, "ViewReportedPhoto", view(report_id))


async def test_a_report_reaches_no_photo_of_another_group(world, fails):
    group_id, (_, member) = world.new_group()
    other_group, _ = world.new_group()
    photo = await world.share(member, group_id)
    report_id, administrator = world.new_report(other_group, photo.photo_id)
    with fails("NOT_FOUND"):
        await world.call(administrator, "ViewReportedPhoto", view(report_id))
    await world.call(administrator, "DeleteReportedPhoto", m.DeleteReportedPhotoRequest(report_id=report_id, reason="x"))
    assert await world.album(member, group_id) == [photo.photo_id]
    assert await world.audits(photo.photo_id) == []


async def test_deleting_a_reported_photo_is_audited_once(world, fails):
    group_id, (_, member) = world.new_group()
    photo = await world.share(member, group_id)
    report_id, administrator = world.new_report(group_id, photo.photo_id)
    for reason in ("", "  ", "x" * 501, "a\x00b", "a\nb"):
        with fails("INVALID_ARGUMENT"):
            await world.call(administrator, "DeleteReportedPhoto",
                             m.DeleteReportedPhotoRequest(report_id=report_id, reason=reason))
    for _ in range(2):
        await world.call(administrator, "DeleteReportedPhoto", m.DeleteReportedPhotoRequest(report_id=report_id, reason="spam"))
    (event,) = await world.audits(photo.photo_id)
    assert (event.operation, event.reason, event.report_id, list(event.organization_ids)) == (
        audit_pb2.AUDIT_OPERATION_REPORTED_PHOTO_DELETED, "spam", report_id, [])
    assert await world.books_balance(group_id) == (0, 0)
    with fails("NOT_FOUND"):
        await world.call(administrator, "ViewReportedPhoto", view(report_id))


@pytest.mark.parametrize("switched_off", ["images", "active"])
async def test_deleting_stays_possible_when_uploading_is_not(world, switched_off):
    group_id, (_, member) = world.new_group()
    photo = await world.share(member, group_id)
    group = world.group.groups[group_id]
    if switched_off == "images":
        group.rules.images_enabled = False
    else:
        group.active = False
    await world.call(member, "DeletePhoto", delete(group_id, photo.photo_id))
    assert await world.books_balance(group_id) == (0, 0)
