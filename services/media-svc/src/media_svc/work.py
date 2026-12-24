"""Media's timed jobs. Each may run again after a crash, so each checks what is already done."""
from __future__ import annotations

import uuid
from collections.abc import Mapping
from dataclasses import dataclass
from typing import TYPE_CHECKING

from sqlalchemy import delete, update
from sqlalchemy.ext.asyncio import AsyncSession

from circleup_events import Job
from circleup_events.jobs import JobHandler

from . import objects as names
from . import store
from .images import THUMBNAIL_TYPE, ImageReader
from .models import Photo, Upload, UploadState

if TYPE_CHECKING:
    from .storage import ObjectStorage


@dataclass(frozen=True)
class Work:
    storage: ObjectStorage
    images: ImageReader

    def handlers(self) -> Mapping[str, JobHandler]:
        return {store.EXPIRE_UPLOAD: self.expire_upload, store.CLEAR_UPLOAD: self.clear_upload,
                store.MAKE_THUMBNAIL: self.make_thumbnail, store.DELETE_PHOTO: self.delete_photo}

    async def expire_upload(self, session: AsyncSession, job: Job) -> None:
        """Give an unused reservation back. Needs no storage, so the quota is free even while storage is down."""
        found = await store.lock_upload(session, uuid.UUID(job.payload["upload_id"]))
        if found and found[1].state == UploadState.PENDING:
            await store.end(session, *found, UploadState.EXPIRED)

    async def clear_upload(self, session: AsyncSession, job: Job) -> None:
        """Delete what an ended upload left behind. A photo that it became stays."""
        upload_id = uuid.UUID(job.payload["upload_id"])
        await self.storage.delete(names.incoming(upload_id))
        if await session.get(Photo, upload_id) is None:
            # Checked bytes whose publication did not succeed.
            await self.storage.delete(names.original(upload_id))
        if job.payload.get("late"):  # the last look at this upload: remove the reservation itself, unless it became a photo
            await self.expire_upload(session, job)
            await session.execute(delete(Upload).where(Upload.upload_id == upload_id, Upload.state != UploadState.COMPLETED))

    async def make_thumbnail(self, session: AsyncSession, job: Job) -> None:
        photo_id = uuid.UUID(job.payload["photo_id"])
        photo = await session.get(Photo, photo_id)
        if photo is None:
            # Deleted. An earlier attempt may have stored its thumbnail and then failed.
            await self.storage.delete(names.thumbnail(photo_id))
            return
        if photo.thumbnail_time is not None:
            return
        async with self.images.room():  # if there is none, the job is tried again later
            data = await self.storage.read(names.original(photo_id), photo.byte_size)
            if data is None:
                raise LookupError("the original is missing")  # also tried again; the photo may just be being deleted
            small = await self.images.thumbnail(data)
            del data
        await self.storage.write(names.thumbnail(photo_id), small, THUMBNAIL_TYPE)
        done = await session.execute(update(Photo).where(Photo.photo_id == photo_id).values(thumbnail_time=store.now())
                                     .returning(Photo.photo_id).execution_options(synchronize_session=False))
        if done.first() is None:  # deleted in the meantime
            await self.storage.delete(names.thumbnail(photo_id))

    async def delete_photo(self, session: AsyncSession, job: Job) -> None:
        photo_id = uuid.UUID(job.payload["photo_id"])
        await self.storage.delete(names.original(photo_id), names.thumbnail(photo_id))
