"""MediaService RPC handlers. The contract is proto/circleup/media/v1/media.proto.

Group decides who may do what, at the time of each request. Media decides what is a photo and what fits.
"""
from __future__ import annotations

import asyncio
import datetime as dt
import hashlib
import logging
import re
import unicodedata
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass, field, replace

from google.protobuf.timestamp_pb2 import Timestamp
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.common.v1 import actions_pb2, audit_pb2, events_pb2
from circleup.media.v1 import media_pb2 as m
from circleup_grpc import (
    FailedPrecondition,
    InvalidArgument,
    NotFound,
    PermissionDenied,
    ServiceError,
    Unavailable,
    current_actor,
)

from . import objects as names
from . import paging, store
from .app import Dependencies
from .config import DOWNLOAD_SECONDS
from .folders import FolderMethods, chosen
from .images import DecoderFailed, ImageInfo, NoRoom, NotAnImage
from .models import CAPTION_LENGTH, Album, Photo, Upload, UploadState, messaging
from .objects import SignedLink

log = logging.getLogger("media_svc")

#: As in Group, which stores the reason in its audit log.
REASON_LENGTH = 500
SHA256 = re.compile(r"[0-9a-f]{64}")
IMAGE_TYPES = frozenset({"image/jpeg", "image/png", "image/webp"})
#: A reservation outlives its link, so an upload that ends at the last moment can still be completed.
GRACE = dt.timedelta(minutes=5)
#: How long a repeated CompleteUpload waits for the one before it. Waiting costs no memory.
REPEAT_WAIT_SECONDS = 20.0

_REJECTIONS = {
    "UPLOAD_MISMATCH": "The uploaded file is not the one that was announced",
    "UNSUPPORTED_IMAGE_TYPE": "The file is not a complete JPEG, PNG or WebP image, or has too many pixels",
}


@dataclass
class _Turn:
    """The requests that complete one upload: the one at work and those that wait."""

    lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    users: int = 0


class MediaService(FolderMethods):
    def __init__(self, dependencies: Dependencies | None) -> None:
        #: None only in a server without a lifespan, which can say what it offers but not do it.
        self._deps: Dependencies = dependencies  # type: ignore[assignment]
        self._completing: dict[uuid.UUID, _Turn] = {}

    # --- Uploads --------------------------------------------------------------------------------------

    async def CreateUpload(self, request, context):
        account_id = current_actor().account_id
        if request.byte_size <= 0:
            raise InvalidArgument("byte_size must be positive")
        if not SHA256.fullmatch(request.sha256):
            raise InvalidArgument("sha256 must be 64 lowercase hexadecimal digits")
        if len(request.caption) > CAPTION_LENGTH or "\x00" in request.caption:
            raise InvalidArgument(f"caption must have at most {CAPTION_LENGTH} characters")
        folder_id = chosen(request.folder_id)
        limits = (await self._deps.group.authorize(account_id, request.group_id, actions_pb2.ACTION_PHOTO_UPLOAD)).limits
        if request.content_type not in IMAGE_TYPES & limits.content_types:
            raise InvalidArgument("This group does not accept this image type", reason="UNSUPPORTED_IMAGE_TYPE")
        if request.byte_size > limits.file_bytes:
            raise InvalidArgument(f"A photo may have at most {limits.file_bytes} bytes", reason="FILE_TOO_LARGE")
        upload_id, sha256 = uuid.uuid4(), bytes.fromhex(request.sha256)
        # Signed first, so a reservation never exists without a link. The link leaves only after the commit.
        link = await self._deps.storage.upload_link(names.incoming(upload_id), request.content_type, request.byte_size, sha256)
        async with self._deps.sessions.begin() as session:
            await store.reserve(session, Upload(
                upload_id=upload_id, group_id=_group_id(request.group_id), account_id=account_id,
                state=UploadState.PENDING.value, content_type=request.content_type, byte_size=request.byte_size,
                sha256=sha256, caption=request.caption, folder_id=folder_id, expire_time=link.expire_time + GRACE), limits)
        return m.CreateUploadResponse(upload_id=str(upload_id), upload=_signed(link))

    async def CompleteUpload(self, request, context):
        account_id = current_actor().account_id
        await self._deps.group.authorize(account_id, request.group_id, actions_pb2.ACTION_PHOTO_UPLOAD)
        async with self._deps.sessions() as session:
            upload = await self._own_upload(session, request, account_id)
            if upload.state != UploadState.PENDING:
                return m.CompleteUploadResponse(photo=await _outcome(session, upload))
        if upload.expire_time <= store.now():
            raise _expired()
        async with self._one_at_a_time(upload.upload_id):
            return m.CompleteUploadResponse(photo=await self._complete(request, account_id, upload.upload_id))

    @asynccontextmanager
    async def _one_at_a_time(self, upload_id: uuid.UUID) -> AsyncIterator[None]:
        """A repeated request waits for the first without the file in memory, and leaves the room for it to others.

        This only saves work. What keeps the books right, also with several replicas, is the lock in the database.
        """
        turn = self._completing.setdefault(upload_id, _Turn())
        turn.users += 1
        try:
            try:
                async with asyncio.timeout(REPEAT_WAIT_SECONDS):
                    await turn.lock.acquire()
            except TimeoutError:
                raise Unavailable("This photo is still being checked. Try again") from None
            try:
                yield
            finally:
                turn.lock.release()
        finally:
            turn.users -= 1
            if not turn.users:
                del self._completing[upload_id]

    async def _complete(self, request, account_id: str, upload_id: uuid.UUID) -> m.Photo:
        async with self._deps.sessions() as session:
            upload = await self._own_upload(session, request, account_id)
        image, stored_bytes, rejection = None, 0, ""
        if upload.state == UploadState.PENDING:  # not, if the request before this one has completed or ended it
            # Without a transaction: reading and checking 10 MB takes a while.
            try:
                async with self._deps.images.room():
                    image, stored_bytes, rejection = await self._check_and_store(upload)
            except NoRoom:
                raise Unavailable("Too many photos are being checked. Try again") from None
        # Again: membership, the group's state and its limits may have changed since.
        limits = (await self._deps.group.authorize(account_id, request.group_id, actions_pb2.ACTION_PHOTO_UPLOAD)).limits
        async with self._deps.sessions.begin() as session:
            found = await store.lock_upload(session, upload_id)
            if found is None:
                raise _no_upload()
            album, upload = found
            if upload.state != UploadState.PENDING:  # completed or ended at the same time
                return await _outcome(session, upload)
            if image and image.content_type not in limits.content_types:
                raise FailedPrecondition("The group no longer accepts this image type", reason="UNSUPPORTED_IMAGE_TYPE")
            if image:
                return _photo(await store.publish(session, album, upload, limits, content_type=image.content_type,
                                                  byte_size=stored_bytes, width=image.width, height=image.height))
            await store.end(session, album, upload, UploadState.REJECTED, rejection)
        raise _rejected(rejection)

    async def _check_and_store(self, upload: Upload) -> tuple[ImageInfo | None, int, str]:
        """What the photo is, the size of the stored file, and why it is refused.

        The bytes live only in here, so that they are gone when the room for them is given to the next one.
        """
        data = await self._deps.storage.read(names.incoming(upload.upload_id), upload.byte_size)
        if data is None:
            raise FailedPrecondition("The file has not been uploaded yet", reason="UPLOAD_MISMATCH")
        image, rejection = await self._check(upload, data)
        if image is None:
            return None, 0, rejection
        del data
        # These bytes, not a copy made by storage: checked, and without the place where the photo was taken.
        await self._deps.storage.write(names.original(upload.upload_id), image.data, image.content_type)
        return replace(image, data=b""), len(image.data), ""

    async def _check(self, upload: Upload, data: bytes) -> tuple[ImageInfo | None, str]:
        """What the stored bytes really are, or why they are refused for good."""
        if len(data) != upload.byte_size or hashlib.sha256(data).digest() != upload.sha256:
            return None, "UPLOAD_MISMATCH"
        try:
            image = await self._deps.images.inspect(data)
        except NotAnImage:
            return None, "UNSUPPORTED_IMAGE_TYPE"
        except DecoderFailed as error:
            log.warning("image decoder failed (%s)", error)
            raise Unavailable("The photo could not be checked") from error
        return (image, "") if image.content_type == upload.content_type else (None, "UPLOAD_MISMATCH")

    async def AbortUpload(self, request, context):
        account_id = current_actor().account_id
        # Not PHOTO_UPLOAD: giving quota back stays possible when uploading no longer is.
        await self._deps.group.authorize(account_id, request.group_id, actions_pb2.ACTION_PHOTO_DELETE)
        async with self._deps.sessions.begin() as session:
            upload = await self._own_upload(session, request, account_id)
            found = await store.lock_upload(session, upload.upload_id)
            if found and found[1].state == UploadState.COMPLETED:
                raise FailedPrecondition("The upload is already complete; delete the photo instead")
            if found and found[1].state == UploadState.PENDING:
                await store.end(session, *found, UploadState.ABORTED)
        return m.AbortUploadResponse()

    async def _own_upload(self, session: AsyncSession, request, account_id: str) -> Upload:
        upload_id = store.parse_id(request.upload_id)
        upload = await session.get(Upload, upload_id) if upload_id else None
        if upload is None or upload.group_id != store.parse_id(request.group_id) or upload.account_id != account_id:
            raise _no_upload()
        return upload

    # --- Album ----------------------------------------------------------------------------------------

    async def ListPhotos(self, request, context):
        size, after = paging.read(request.page_size, request.page_token)
        folder_id = chosen(request.folder_id)
        period = [_moment(request, name) for name in ("create_after", "create_before")]
        await self._deps.group.authorize(current_actor().account_id, request.group_id, actions_pb2.ACTION_PHOTO_VIEW)
        async with self._deps.sessions() as session:
            group_id = _group_id(request.group_id)
            if folder_id and await store.folder_in(session, group_id, folder_id) is None:
                raise store.no_folder()
            photos = await store.page(session, group_id, after, size + 1, folder_id, *period)
        more = len(photos) > size
        photos = photos[:size]
        return m.ListPhotosResponse(
            photos=[_photo(p) for p in photos],
            next_page_token=paging.token((photos[-1].create_time, photos[-1].photo_id)) if more else "")

    async def GetPhoto(self, request, context):
        await self._deps.group.authorize(current_actor().account_id, request.group_id, actions_pb2.ACTION_PHOTO_VIEW)
        return m.GetPhotoResponse(photo=_photo(await self._photo_in(request.group_id, request.photo_id)))

    async def GetStorageUsage(self, request, context):
        access = await self._deps.group.authorize(
            current_actor().account_id, request.group_id, actions_pb2.ACTION_PHOTO_VIEW)
        async with self._deps.sessions() as session:
            album = await session.get(Album, _group_id(request.group_id))
        return m.GetStorageUsageResponse(
            used_bytes=album.used_bytes if album else 0, reserved_bytes=album.reserved_bytes if album else 0,
            limit_bytes=access.limits.group_bytes)

    async def CreateDownloadUrl(self, request, context):
        if request.variant not in (m.PHOTO_VARIANT_ORIGINAL, m.PHOTO_VARIANT_THUMBNAIL):
            raise InvalidArgument("variant is required")
        checked = store.now()
        await self._deps.group.authorize(current_actor().account_id, request.group_id, actions_pb2.ACTION_PHOTO_VIEW)
        photo = await self._photo_in(request.group_id, request.photo_id)
        if request.variant == m.PHOTO_VARIANT_THUMBNAIL and photo.thumbnail_time is None:
            raise FailedPrecondition("The thumbnail is not ready yet")
        name = names.original if request.variant == m.PHOTO_VARIANT_ORIGINAL else names.thumbnail
        return m.CreateDownloadUrlResponse(download=_signed(await self._download(name(photo.photo_id), checked)))

    async def _photo_in(self, group_id: str, photo_id: str) -> Photo:
        async with self._deps.sessions() as session:
            photo = await store.photo_in(session, store.parse_id(group_id), store.parse_id(photo_id))
        if photo is None:
            raise _no_photo()
        return photo

    async def _download(self, name: str, checked: dt.datetime) -> SignedLink:
        """A link that ends at most 60 seconds after ``checked``, the moment just before permission was asked for."""
        end = checked + dt.timedelta(seconds=DOWNLOAD_SECONDS)
        for _ in range(3):  # again if signing itself took so long that the link would end too late
            seconds = min(int((end - store.now()).total_seconds()), DOWNLOAD_SECONDS)
            if seconds < 1:
                break
            link = await self._deps.storage.download_link(name, seconds)
            if link.expire_time <= end:
                return link
        raise Unavailable("The request took too long")

    async def DeletePhoto(self, request, context):
        account_id = current_actor().account_id
        access = await self._deps.group.authorize(account_id, request.group_id, actions_pb2.ACTION_PHOTO_DELETE)
        async with self._deps.sessions.begin() as session:
            album = await store.lock_album(session, _group_id(request.group_id))
            photo = await store.photo_in(session, album.group_id, store.parse_id(request.photo_id)) if album else None
            if album is None or photo is None:
                raise _no_photo()
            own = photo.uploader_account_id == account_id
            if not own and not access.is_owner:
                raise PermissionDenied("Only the uploader or the group's owner may delete this photo")
            await store.remove(session, album, photo)
            if not own:
                await messaging.publish(session, events_pb2.AuditRecorded(
                    operation=audit_pb2.AUDIT_OPERATION_PHOTO_DELETED_BY_OWNER, actor_account_id=account_id,
                    target_id=str(photo.photo_id), group_id=str(photo.group_id)))
        return m.DeletePhotoResponse()

    # --- One reported photo, for the administrators who handle its report -------------------------------

    async def ViewReportedPhoto(self, request, context):
        account_id = current_actor().account_id
        checked = store.now()
        reported = await self._deps.group.authorize_reported_photo(account_id, request.report_id)
        async with self._deps.sessions.begin() as session:
            photo = await store.photo_in(session, store.parse_id(reported.group_id), store.parse_id(reported.photo_id))
            if photo is None:
                raise _no_photo()
            await _audit_report(session, audit_pb2.AUDIT_OPERATION_REPORTED_PHOTO_VIEWED, account_id, request.report_id,
                                reported.organization_id, photo)
        # Only now that the audit event is committed.
        link = await self._download(names.original(photo.photo_id), checked)
        return m.ViewReportedPhotoResponse(photo=_photo(photo), download=_signed(link))

    async def DeleteReportedPhoto(self, request, context):
        account_id, reason = current_actor().account_id, unicodedata.normalize("NFC", request.reason).strip()
        if not 1 <= len(reason) <= REASON_LENGTH or not reason.isprintable():
            raise InvalidArgument(f"reason must be 1 to {REASON_LENGTH} printable characters")
        reported = await self._deps.group.authorize_reported_photo(account_id, request.report_id)
        async with self._deps.sessions.begin() as session:
            album = await store.lock_album(session, _group_id(reported.group_id))
            photo = await store.photo_in(session, album.group_id, store.parse_id(reported.photo_id)) if album else None
            if album and photo:  # otherwise it is gone already, and there is nothing further to record
                await store.remove(session, album, photo)
                await _audit_report(session, audit_pb2.AUDIT_OPERATION_REPORTED_PHOTO_DELETED, account_id,
                                    request.report_id, reported.organization_id, photo, reason)
        return m.DeleteReportedPhotoResponse()


async def _audit_report(session: AsyncSession, operation, account_id: str, report_id: str, organization_id: str, photo: Photo,
                        reason: str = "") -> None:
    await messaging.publish(session, events_pb2.AuditRecorded(
        operation=operation, actor_account_id=account_id, target_id=str(photo.photo_id), reason=reason,
        report_id=report_id, organization_ids=[organization_id] if organization_id else []))


async def _outcome(session: AsyncSession, upload: Upload) -> m.Photo:
    """The answer to completing an upload that is no longer pending: always the same."""
    if upload.state == UploadState.COMPLETED:
        photo = await store.photo_in(session, upload.group_id, upload.upload_id)
        if photo is None:
            raise _no_photo()
        return _photo(photo)
    if upload.state == UploadState.REJECTED:
        raise _rejected(upload.reject_reason or "")
    raise _expired()


def _moment(request: m.ListPhotosRequest, name: str) -> dt.datetime | None:
    if not request.HasField(name):
        return None
    try:
        return getattr(request, name).ToDatetime(tzinfo=dt.timezone.utc)
    except (ValueError, OverflowError):
        raise InvalidArgument(f"{name} is not valid") from None


def _group_id(value: str) -> uuid.UUID:
    group_id = store.parse_id(value)
    if group_id is None:  # Group allowed it, so this cannot be a real group
        raise NotFound("No such group")
    return group_id


def _no_upload() -> ServiceError:
    return NotFound("No such upload")


def _no_photo() -> ServiceError:
    return NotFound("No such photo")


def _expired() -> ServiceError:
    return FailedPrecondition("The upload has ended; start a new one")


def _rejected(reason: str) -> ServiceError:
    return FailedPrecondition(_REJECTIONS[reason], reason=reason)


def _timestamp(value: dt.datetime) -> Timestamp:
    result = Timestamp()
    result.FromDatetime(value)
    return result


def _signed(link: SignedLink) -> m.SignedRequest:
    return m.SignedRequest(method=link.method, url=link.url, headers=link.headers, expire_time=_timestamp(link.expire_time))


def _photo(photo: Photo) -> m.Photo:
    # Always READY: a photo is published only after it was validated. The thumbnail may follow later.
    return m.Photo(
        photo_id=str(photo.photo_id), group_id=str(photo.group_id), uploader_account_id=photo.uploader_account_id,
        status=m.PHOTO_STATUS_READY, content_type=photo.content_type, byte_size=photo.byte_size, width=photo.width,
        height=photo.height, thumbnail_ready=photo.thumbnail_time is not None, caption=photo.caption,
        create_time=_timestamp(photo.create_time), folder_id=str(photo.folder_id or ""))
