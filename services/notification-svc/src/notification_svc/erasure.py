"""Deletes what belongs to a deleted account (OPEN-18). See docs/domain-events.md, "Account deletion"."""
from __future__ import annotations

import datetime as dt

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.common.v1 import events_pb2
from circleup_events import Handler

from .models import Delivery, Device, Notification, Preferences, messaging


async def account_deleted(session: AsyncSession, event: events_pb2.DomainEvent) -> None:
    """Devices, preferences and notifications. Their waiting jobs then find nothing and end."""
    account_id = event.account_deleted.account_id
    # Locked first: a notification that is being delivered at this moment gets no further deliveries afterwards.
    await session.execute(select(Notification.notification_id).where(Notification.account_id == account_id)
                          .order_by(Notification.notification_id).with_for_update())
    await session.execute(delete(Delivery).where(Delivery.notification_id.in_(
        select(Notification.notification_id).where(Notification.account_id == account_id)))
        .execution_options(synchronize_session=False))
    for table in (Notification, Device, Preferences):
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
