"""Deletes where a deleted account was (OPEN-18). See docs/domain-events.md, "Account deletion".

Samples that still wait in Redis are not stored once their session is gone. The worker drops them with its next batch,
and after 45 minutes at the latest (see worker.py).
"""
from __future__ import annotations

import datetime as dt

from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.common.v1 import events_pb2
from circleup_events import Handler

from . import store
from .models import LocationPin, SharingSession, messaging


async def account_deleted(session: AsyncSession, event: events_pb2.DomainEvent) -> None:
    account_id = event.account_deleted.account_id
    # Ends what is still open, with the locks in the usual order, and deletes the positions.
    await store.revoke(session, None, account_id)
    for table in (SharingSession, LocationPin):
        await session.execute(delete(table).where(table.account_id == account_id).execution_options(synchronize_session=False))
    await report(session, account_id, event.event_id)


async def report(session: AsyncSession, account_id: str, event_id: str) -> None:
    """Tell Identity that this service is done."""
    message = events_pb2.AccountDataErased(account_id=account_id, deletion_event_id=event_id,
                                           outcome=events_pb2.ERASURE_OUTCOME_ERASED)
    message.erase_time.FromDatetime(dt.datetime.now(dt.timezone.utc))
    await messaging.publish(session, message)


#: The same event may arrive again: once Group is done, daily while a report is missing, and after a restored backup.
EVENT_HANDLERS = {"account_deleted": Handler(apply=account_deleted, repeat=account_deleted)}
