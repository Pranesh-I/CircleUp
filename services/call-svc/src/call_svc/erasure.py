"""Removes a deleted account from call records (OPEN-18). See docs/domain-events.md, "Account deletion".

The calls themselves stay. A seat is needed until LiveKit confirmed that its holder is out, so while one is left the
rest waits in a job.
"""
from __future__ import annotations

import datetime as dt
import uuid
from collections.abc import Mapping

from sqlalchemy import delete, exists, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.common.v1 import events_pb2
from circleup_events import Handler, Job
from circleup_events.jobs import JobHandler

from . import store
from .models import Call, CallParticipant, CallSeat, jobs, messaging

ERASE = "erase_account"
#: LiveKit usually confirms within a second.
LOOK_AGAIN = dt.timedelta(seconds=10)


async def account_deleted(session: AsyncSession, event: events_pb2.DomainEvent) -> None:
    await erase(session, event.account_deleted.account_id, event.event_id)


async def look_again(session: AsyncSession, job: Job) -> None:
    await erase(session, job.payload["account_id"], job.payload["event_id"])


async def erase(session: AsyncSession, account_id: str, event_id: str) -> None:
    for call_id in await store.calls_of(session, None, account_id):
        await store.revoke(session, call_id, account_id)
    await session.flush()
    # The calls before their seats, like everybody else, and always in the same order.
    await session.execute(select(Call.call_id).where(or_(
        Call.initiator_account_id == account_id,
        exists().where(CallParticipant.call_id == Call.call_id, CallParticipant.account_id == account_id),
        exists().where(CallSeat.call_id == Call.call_id, CallSeat.account_id == account_id)))
        .order_by(Call.call_id).with_for_update())
    if await session.scalar(select(exists().where(CallSeat.account_id == account_id, CallSeat.cut_time.is_(None)))):
        # A new key each time, because a job that ran does not run again.
        await jobs.schedule(session, ERASE, f"{event_id}:{uuid.uuid4()}", await store.database_time(session) + LOOK_AGAIN,
                            {"account_id": account_id, "event_id": event_id})
        return
    for table in (CallSeat, CallParticipant):
        await session.execute(delete(table).where(table.account_id == account_id).execution_options(synchronize_session=False))
    # Empty means that the person who started the call no longer has an account.
    await session.execute(update(Call).where(Call.initiator_account_id == account_id).values(initiator_account_id="")
                          .execution_options(synchronize_session=False))
    await report(session, account_id, event_id)


async def report(session: AsyncSession, account_id: str, event_id: str) -> None:
    """Tell Identity that this service is done."""
    message = events_pb2.AccountDataErased(account_id=account_id, deletion_event_id=event_id,
                                           outcome=events_pb2.ERASURE_OUTCOME_ERASED)
    message.erase_time.FromDatetime(dt.datetime.now(dt.timezone.utc))
    await messaging.publish(session, message)


#: The same event may arrive again: once Group is done, daily while a report is missing, and after a restored backup.
EVENT_HANDLERS: Mapping[str, Handler] = {"account_deleted": Handler(apply=account_deleted, repeat=account_deleted)}
JOB_HANDLERS: Mapping[str, JobHandler] = {ERASE: look_again}
