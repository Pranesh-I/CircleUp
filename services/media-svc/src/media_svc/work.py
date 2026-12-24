"""Media's timed jobs. Each may run again after a crash, so each checks what is already done."""
from __future__ import annotations

import uuid
from collections.abc import Mapping
from dataclasses import dataclass
from typing import TYPE_CHECKING

from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from circleup_events import Job
from circleup_events.jobs import JobHandler

from . import objects as names
from . import store
from .images import THUMBNAIL_TYPE, ImageReader
from .models import Photo

if TYPE_CHECKING:
    from .storage import ObjectStorage


@dataclass(frozen=True)
class Work:
    storage: ObjectStorage
    images: ImageReader

    def handlers(self) -> Mapping[str, JobHandler]:
        return {store.MAKE_THUMBNAIL: self.make_thumbnail}

    async def make_thumbnail(self, session: AsyncSession, job: Job) -> None:
        photo_id = uuid.UUID(job.payload["photo_id"])
        photo = await session.get(Photo, photo_id)
        if photo is None:
            # Deleted. An earlier attempt may have stored its thumbnail and then failed.
            await self.storage.delete(names.thumbnail(photo_id))
            return
        if photo.thumbnail_time is not None:
            return
        data = await self.storage.read(names.original(photo_id), photo.byte_size)
        if data is None:
            raise LookupError("the original is missing")  # tried again later; the photo may just be being deleted
        await self.storage.write(names.thumbnail(photo_id), await self.images.thumbnail(data), THUMBNAIL_TYPE)
        done = await session.execute(update(Photo).where(Photo.photo_id == photo_id).values(thumbnail_time=store.now())
                                     .returning(Photo.photo_id).execution_options(synchronize_session=False))
        if done.first() is None:  # deleted in the meantime
            await self.storage.delete(names.thumbnail(photo_id))
