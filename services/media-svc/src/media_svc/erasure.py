"""Deletes a deleted account's photos and uploads (OPEN-18). See docs/domain-events.md, "Account deletion".

The rows go at once. The files are deleted by the usual jobs, and Media reports only when none of these is left. That
includes the late look at an upload, so with an upload under way it takes up to about an hour and a quarter.
"""
from __future__ import annotations

import datetime as dt
import uuid
from collections.abc import Mapping

from sqlalchemy import delete, func, or_, select, union, update
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.common.v1 import events_pb2
from circleup_events import Handler, Job
from circleup_events.jobs import JobHandler

from . import store
from .models import Folder, Photo, Upload, UploadState, jobs, messaging

REPORT = "report_erasure"
#: The soonest that it is checked again whether the files are gone.
LOOK_AGAIN = dt.timedelta(seconds=15)


async def account_deleted(session: AsyncSession, event: events_pb2.DomainEvent) -> None:
    account_id = event.account_deleted.account_id
    removed = await _remove(session, account_id)
    # Files that an earlier delivery of this event could not delete yet are waited for too.
    table = jobs.table
    for payload in await session.scalars(select(table.c.payload).where(
            table.c.name == REPORT, table.c.payload["event_id"].astext == event.event_id)):
        removed |= set(payload["files"])
    await _plan(session, account_id, event.event_id, removed, store.now())


async def report_when_gone(session: AsyncSession, job: Job) -> None:
    account_id, event_id = job.payload["account_id"], job.payload["event_id"]
    files = set(job.payload["files"]) | await _remove(session, account_id)
    table = jobs.table
    left = await session.scalar(select(func.max(table.c.next_attempt_time)).where(
        table.c.finish_time.is_(None), or_(table.c.payload["photo_id"].astext.in_(files),
                                           table.c.payload["upload_id"].astext.in_(files))))
    if left is not None:
        await _plan(session, account_id, event_id, files, max(left, store.now()) + LOOK_AGAIN)
        return
    # The late look removes these too. What can be left is an upload whose photo was deleted in between.
    await session.execute(delete(Upload).where(Upload.account_id == account_id, Upload.state != UploadState.PENDING))
    message = events_pb2.AccountDataErased(account_id=account_id, deletion_event_id=event_id,
                                           outcome=events_pb2.ERASURE_OUTCOME_ERASED)
    message.erase_time.FromDatetime(store.now())
    await messaging.publish(session, message)


async def _remove(session: AsyncSession, account_id: str) -> set[str]:
    """Delete the account's photos, end its uploads and have their files deleted. Returns the IDs of all of them.

    Its folders stay, because they hold the photos of others.
    """
    await session.execute(update(Folder).where(Folder.creator_account_id == account_id).values(creator_account_id=None)
                          .execution_options(synchronize_session=False))
    albums = union(select(Photo.group_id).where(Photo.uploader_account_id == account_id),
                   select(Upload.group_id).where(Upload.account_id == account_id))
    files: set[str] = set()
    for group_id in sorted(await session.scalars(albums)):
        album = await store.lock_album(session, group_id)
        assert album is not None  # noqa: S101 - albums are never deleted
        for photo in (await session.scalars(select(Photo).where(
                Photo.group_id == group_id, Photo.uploader_account_id == account_id))).all():
            files.add(str(photo.photo_id))
            await store.remove(session, album, photo)
        await session.flush()
        for upload in (await session.scalars(select(Upload).where(
                Upload.group_id == group_id, Upload.account_id == account_id)
                .execution_options(populate_existing=True))).all():
            files.add(str(upload.upload_id))
            if upload.state == UploadState.PENDING:
                await store.end(session, album, upload, UploadState.ABORTED)
        await session.flush()
    return files


async def _plan(session: AsyncSession, account_id: str, event_id: str, files: set[str], due_time: dt.datetime) -> None:
    # A new key each time, because a job that ran does not run again.
    await jobs.schedule(session, REPORT, f"{event_id}:{uuid.uuid4()}", due_time,
                        {"account_id": account_id, "event_id": event_id, "files": sorted(files)})


#: The same event may arrive again: once Group is done, daily while a report is missing, and after a restored backup.
EVENT_HANDLERS: Mapping[str, Handler] = {"account_deleted": Handler(apply=account_deleted, repeat=account_deleted)}
JOB_HANDLERS: Mapping[str, JobHandler] = {REPORT: report_when_gone}
