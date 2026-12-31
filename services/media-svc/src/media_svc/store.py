"""Media's own database: the album, its quota and its reservations.

Everything that counts towards a group's quota changes under a lock on the group's album row, so
simultaneous requests are decided one after the other and never exceed the limit together.
"""
from __future__ import annotations

import datetime as dt
import uuid
from dataclasses import dataclass

from sqlalchemy import delete, select, tuple_
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from circleup_grpc import FailedPrecondition, NotFound, ResourceExhausted

from .models import Album, Folder, Photo, Upload, UploadState, jobs

Position = tuple[dt.datetime, uuid.UUID]
#: Approved maxima (docs/requirements/business-rules-v1.md). Group's rules can only tighten them.
MAXIMUM_FILE_BYTES = 10_000_000
MAXIMUM_GROUP_BYTES = 1_000_000_000
#: How long after its reservation has ended an upload's objects are deleted once more. A transfer that began
#: just before its link expired may still arrive after the first deletion.
LATE = dt.timedelta(hours=1)

EXPIRE_UPLOAD, CLEAR_UPLOAD = "expire_upload", "clear_upload"
MAKE_THUMBNAIL, DELETE_PHOTO = "make_thumbnail", "delete_photo"


@dataclass(frozen=True)
class Limits:
    """What the group's current rules allow."""

    content_types: frozenset[str]
    file_bytes: int
    group_bytes: int


def now() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


def parse_id(value: str) -> uuid.UUID | None:
    try:
        return uuid.UUID(value)
    except ValueError:
        return None


def quota_exceeded() -> ResourceExhausted:
    return ResourceExhausted("The group's photo storage is full", reason="STORAGE_QUOTA_EXCEEDED")


async def lock_album(session: AsyncSession, group_id: uuid.UUID) -> Album | None:
    """The group's album. Changes to it wait for each other until the transaction ends. None before its first upload."""
    return await session.scalar(select(Album).where(Album.group_id == group_id).with_for_update()
                                .execution_options(populate_existing=True))


async def open_album(session: AsyncSession, group_id: uuid.UUID) -> Album:
    """The group's album, locked. It is created if this is the first time."""
    await session.execute(insert(Album).values(group_id=group_id).on_conflict_do_nothing())
    album = await lock_album(session, group_id)
    assert album is not None  # noqa: S101 - albums are never deleted
    return album


async def folder_in(session: AsyncSession, group_id: uuid.UUID, folder_id: uuid.UUID | None) -> Folder | None:
    return await session.scalar(select(Folder).where(Folder.folder_id == folder_id, Folder.group_id == group_id)
                                .execution_options(populate_existing=True)) if folder_id else None


def no_folder() -> NotFound:
    return NotFound("No such folder")


async def reserve(session: AsyncSession, upload: Upload, limits: Limits) -> None:
    """Hold ``upload.byte_size`` of the quota until the upload completes, ends or expires."""
    album = await open_album(session, upload.group_id)
    if upload.folder_id and await folder_in(session, album.group_id, upload.folder_id) is None:
        raise no_folder()
    if album.used_bytes + album.reserved_bytes + upload.byte_size > limits.group_bytes:
        raise quota_exceeded()
    album.reserved_bytes += upload.byte_size
    session.add(upload)
    payload = {"upload_id": str(upload.upload_id)}
    await jobs.schedule(session, EXPIRE_UPLOAD, payload["upload_id"], upload.expire_time, payload)
    await jobs.schedule(session, CLEAR_UPLOAD, f"{upload.upload_id}:late", upload.expire_time + LATE,
                        payload | {"late": True})


async def lock_upload(session: AsyncSession, upload_id: uuid.UUID) -> tuple[Album, Upload] | None:
    """The upload as it is now, with its album locked."""
    group_id = await session.scalar(select(Upload.group_id).where(Upload.upload_id == upload_id))
    album = await lock_album(session, group_id) if group_id else None
    if album is None:
        return None
    # Read again: the previous holder of the lock may have changed or removed it.
    upload = await session.get(Upload, upload_id, populate_existing=True)
    return (album, upload) if upload else None


async def end(session: AsyncSession, album: Album, upload: Upload, state: UploadState, reason: str | None = None) -> None:
    """Give a PENDING upload's reservation back and have its objects deleted. Needs the album lock."""
    if upload.state != UploadState.PENDING:
        raise ValueError("only a pending upload can end")
    album.reserved_bytes -= upload.byte_size
    upload.state, upload.reject_reason = state.value, reason
    upload.caption = ""  # personal text with no further use
    await jobs.schedule(session, CLEAR_UPLOAD, f"{upload.upload_id}:ended", now(), {"upload_id": str(upload.upload_id)})


async def publish(session: AsyncSession, album: Album, upload: Upload, limits: Limits, *,
                  content_type: str, byte_size: int, width: int, height: int) -> Photo:
    """Turn a PENDING upload into a photo, within the limits that apply now. Needs the album lock.

    ``byte_size`` is that of the stored file, which has less in it than the upload.
    """
    if upload.state != UploadState.PENDING:
        raise ValueError("only a pending upload can be published")
    if upload.byte_size > limits.file_bytes:
        raise FailedPrecondition("The photo is larger than the group allows now", reason="FILE_TOO_LARGE")
    # Other reservations are not counted: under a tightened limit whoever finishes first gets the space.
    if album.used_bytes + byte_size > limits.group_bytes:
        raise quota_exceeded()
    album.reserved_bytes -= upload.byte_size
    album.used_bytes += byte_size
    photo = Photo(photo_id=upload.upload_id, group_id=upload.group_id, uploader_account_id=upload.account_id,
                  content_type=content_type, byte_size=byte_size, width=width, height=height,
                  caption=upload.caption, folder_id=upload.folder_id, create_time=now())
    session.add(photo)
    upload.state, upload.caption = UploadState.COMPLETED.value, ""
    await jobs.schedule(session, MAKE_THUMBNAIL, str(photo.photo_id), now(), {"photo_id": str(photo.photo_id)})
    await jobs.schedule(session, CLEAR_UPLOAD, f"{upload.upload_id}:ended", now(), {"upload_id": str(upload.upload_id)})
    return photo


async def remove(session: AsyncSession, album: Album, photo: Photo) -> None:
    """Delete a photo, give its bytes back and have its objects deleted. Needs the album lock."""
    album.used_bytes -= photo.byte_size
    await session.delete(photo)
    await session.execute(delete(Upload).where(Upload.upload_id == photo.photo_id))
    await jobs.schedule(session, DELETE_PHOTO, str(photo.photo_id), now(), {"photo_id": str(photo.photo_id)})


async def photo_in(session: AsyncSession, group_id: uuid.UUID | None, photo_id: uuid.UUID | None) -> Photo | None:
    if group_id is None or photo_id is None:
        return None
    return await session.scalar(select(Photo).where(Photo.photo_id == photo_id, Photo.group_id == group_id)
                                .execution_options(populate_existing=True))


async def page(session: AsyncSession, group_id: uuid.UUID, after: Position | None, limit: int,
               folder_id: uuid.UUID | None = None, added_from: dt.datetime | None = None,
               added_before: dt.datetime | None = None) -> list[Photo]:
    """Newest first."""
    query = select(Photo).where(Photo.group_id == group_id)
    if folder_id:
        query = query.where(Photo.folder_id == folder_id)
    if added_from:
        query = query.where(Photo.create_time >= added_from)
    if added_before:
        query = query.where(Photo.create_time < added_before)
    if after:
        query = query.where(tuple_(Photo.create_time, Photo.photo_id) < after)
    return list(await session.scalars(query.order_by(Photo.create_time.desc(), Photo.photo_id.desc()).limit(limit)))
