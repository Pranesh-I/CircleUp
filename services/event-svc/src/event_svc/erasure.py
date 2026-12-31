"""Removes a deleted account from events (OPEN-18). See docs/domain-events.md, "Account deletion".

The events themselves stay, without their creator.
"""
from __future__ import annotations

import datetime as dt

from sqlalchemy import LargeBinary, any_, delete, exists, func, literal, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.common.v1 import events_pb2
from circleup_events import Handler

from . import polls
from .models import Event, EventCall, Journey, Rsvp, idempotency, jobs, messaging
from .outbound import NOTIFY


async def account_deleted(session: AsyncSession, event: events_pb2.DomainEvent) -> None:
    account_id = event.account_deleted.account_id
    # The events first, like everybody who changes one, and always in the same order.
    concerned = (await session.scalars(select(Event).where(or_(
        Event.creator_account_id == account_id, literal(account_id) == any_(Event.known_account_ids),
        exists().where(Rsvp.event_id == Event.event_id, Rsvp.account_id == account_id),
        exists().where(Journey.event_id == Event.event_id, Journey.account_id == account_id)))
        .order_by(Event.event_id).with_for_update().execution_options(populate_existing=True))).all()
    for found in concerned:
        if found.creator_account_id == account_id:
            found.creator_account_id = None
        found.known_account_ids = [known for known in found.known_account_ids if known != account_id]
    await session.flush()
    await session.execute(delete(Rsvp).where(Rsvp.account_id == account_id))
    await session.execute(delete(Journey).where(Journey.account_id == account_id))
    await polls.forget(session, account_id)
    # Also a call that was still to be started: nobody is called by somebody who no longer exists.
    await session.execute(delete(EventCall).where(EventCall.account_id == account_id))
    await _forget_messages(session, account_id)
    await idempotency.forget(session, account_id)
    # Stored answers to other people's requests can name the account as an event's creator.
    keys = idempotency.table
    await session.execute(delete(keys).where(func.pg_catalog.position(
        keys.c.response, literal(account_id.encode(), LargeBinary)) > 0))
    await report(session, account_id, event.event_id)


async def _forget_messages(session: AsyncSession, account_id: str) -> None:
    """Take the account out of the messages to several people, sent or not."""
    table = jobs.table
    accounts = table.c.payload["accounts"]
    named = (await session.execute(select(table.c.job_id, table.c.payload, table.c.finish_time).where(
        table.c.name == NOTIFY, accounts.contains([account_id])).order_by(table.c.job_id).with_for_update())).all()
    for job in named:
        others = [other for other in job.payload["accounts"] if other != account_id]
        if others or job.finish_time is not None:
            await session.execute(update(table).where(table.c.job_id == job.job_id).values(
                payload=job.payload | {"accounts": others}))
        else:
            await session.execute(delete(table).where(table.c.job_id == job.job_id))


async def report(session: AsyncSession, account_id: str, event_id: str) -> None:
    """Tell Identity that this service is done."""
    message = events_pb2.AccountDataErased(account_id=account_id, deletion_event_id=event_id,
                                           outcome=events_pb2.ERASURE_OUTCOME_ERASED)
    message.erase_time.FromDatetime(dt.datetime.now(dt.timezone.utc))
    await messaging.publish(session, message)


#: The same event may arrive again: once Group is done, daily while a report is missing, and after a restored backup.
EVENT_HANDLERS = {"account_deleted": Handler(apply=account_deleted, repeat=account_deleted)}
