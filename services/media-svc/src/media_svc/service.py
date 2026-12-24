"""MediaService RPC handlers. The contract is proto/circleup/media/v1/media.proto.

Group decides who may do what, at the time of each request. Media decides what is a photo and what fits.
"""
from __future__ import annotations

import datetime as dt
import logging
import re
import uuid

from google.protobuf.timestamp_pb2 import Timestamp
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.common.v1 import actions_pb2, audit_pb2, events_pb2
from circleup.media.v1 import media_pb2 as m
from circleup.media.v1 import media_pb2_grpc
from circleup_grpc import (
    FailedPrecondition,
    InvalidArgument,
    NotFound,
    ServiceError,
    Unavailable,
    current_actor,
)

from . import objects as names
from . import store
from .app import Dependencies
from .config import DOWNLOAD_SECONDS
from .models import CAPTION_LENGTH, Photo, Upload, UploadState, messaging
from .objects import SignedLink

log = logging.getLogger("media_svc")

#: As in Group, which stores the reason in its audit log.
REASON_LENGTH = 500
SHA256 = re.compile(r"[0-9a-f]{64}")
IMAGE_TYPES = frozenset({"image/jpeg", "image/png", "image/webp"})
#: A reservation outlives its link, so an upload that ends at the last moment can still be completed.
GRACE = dt.timedelta(minutes=5)


class MediaService(media_pb2_grpc.MediaServiceServicer):
    def __init__(self, dependencies: Dependencies | None) -> None:
        #: None only in a server without a lifespan, which can say what it offers but not do it.
        self._deps: Dependencies = dependencies  # type: ignore[assignment]

    # --- Uploads --------------------------------------------------------------------------------------

    async def CreateUpload(self, request, context):
        account_id = current_actor().account_id
        if request.byte_size <= 0:
            raise InvalidArgument("byte_size must be positive")
        if not SHA256.fullmatch(request.sha256):
            raise InvalidArgument("sha256 must be 64 lowercase hexadecimal digits")
        if len(request.caption) > CAPTION_LENGTH or "\x00" in request.caption:
            raise InvalidArgument(f"caption must have at most {CAPTION_LENGTH} characters")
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
                sha256=sha256, caption=request.caption, expire_time=link.expire_time + GRACE), limits)
        return m.CreateUploadResponse(upload_id=str(upload_id), upload=_signed(link))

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



async def _audit_report(session: AsyncSession, operation, account_id: str, report_id: str, organization_id: str, photo: Photo,
                        reason: str = "") -> None:
    await messaging.publish(session, events_pb2.AuditRecorded(
        operation=operation, actor_account_id=account_id, target_id=str(photo.photo_id), reason=reason,
        report_id=report_id, organization_ids=[organization_id] if organization_id else []))


def _group_id(value: str) -> uuid.UUID:
    group_id = store.parse_id(value)
    if group_id is None:  # Group allowed it, so this cannot be a real group
        raise NotFound("No such group")
    return group_id


def _no_upload() -> ServiceError:
    return NotFound("No such upload")


def _no_photo() -> ServiceError:
    return NotFound("No such photo")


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
        create_time=_timestamp(photo.create_time))
