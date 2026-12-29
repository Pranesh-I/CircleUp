"""Requests to other services that must not get lost.

Each is stored as a timed job in the transaction that causes it, so it exists exactly if the change does. It is
repeated with the same ID until the other service accepts it or it expires, also after a restart (ADR-014).
"""
from __future__ import annotations

import datetime as dt
import logging
import uuid
from collections.abc import Collection, Mapping

import grpc
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.call.v1 import call_pb2, call_pb2_grpc
from circleup.notification.v1 import notification_pb2 as n
from circleup.notification.v1 import notification_pb2_grpc
from circleup_events import Job
from circleup_events.jobs import JobHandler
from circleup_grpc.context import actor_var, idempotency_key_var

from .models import Event, EventCall, jobs
from .store import now, stamp
from .values import KINDS

log = logging.getLogger("event_svc.outbound")

NOTIFY, CALL = "notify", "call"
#: A job holds a database connection while it waits.
TIMEOUT = 3.0
#: How long a message is worth delivering.
CHANGE_LIFETIME = dt.timedelta(hours=24)
STARTED_LIFETIME = dt.timedelta(hours=1)
#: After this, nobody is rung for the start or the request any more.
CALL_LIFETIME = dt.timedelta(minutes=5)
_TRIGGERS = uuid.UUID("5c1f7a52-6c0e-4b52-9a55-0c5c7d1c6f0b")
_KINDS = {name.value: number for number, name in KINDS.items()}


def trigger_id(*occasion: str) -> uuid.UUID:
    """The same occasion always has the same ID."""
    return uuid.uuid5(_TRIGGERS, "/".join(occasion))


async def notify(session: AsyncSession, key: str, kind: n.NotificationKind, event: Event, accounts: Collection[str],
                 lifetime: dt.timedelta, **data: str) -> None:
    """Tell ``accounts`` about ``event``, if ``session`` commits. ``key`` names the occasion."""
    if accounts:
        moment = now()
        await jobs.schedule(session, NOTIFY, key, moment, {
            "kind": n.NotificationKind.Name(kind), "group_id": str(event.group_id), "accounts": sorted(accounts),
            "expire_time": (moment + lifetime).isoformat(), "data": {"event_id": str(event.event_id)} | data})


async def changed(session: AsyncSession, event: Event, accounts: Collection[str], change: str) -> None:
    """``change`` is CHANGED or CANCELLED."""
    await notify(session, f"{event.event_id}:changed:{event.version}", n.NOTIFICATION_KIND_EVENT_CHANGED, event, accounts,
                 CHANGE_LIFETIME, change=change)


async def started(session: AsyncSession, event: Event, occasion: str, accounts: Collection[str]) -> None:
    await notify(session, f"{event.event_id}:started:{occasion}", n.NOTIFICATION_KIND_EVENT_STARTED, event, accounts,
                 STARTED_LIFETIME)


async def call(session: AsyncSession, trigger: uuid.UUID, event: Event, account_id: str, kind: str, moment: dt.datetime) -> None:
    """Have ``account_id`` start the group call that belongs to ``moment``, if ``session`` commits."""
    session.add(EventCall(trigger_id=trigger, event_id=event.event_id, account_id=account_id, call_kind=kind,
                          expire_time=moment + CALL_LIFETIME))
    await jobs.schedule(session, CALL, str(trigger), now(), {"trigger_id": str(trigger)})


class Outbound:
    def __init__(self, notification: grpc.aio.Channel, call: grpc.aio.Channel) -> None:
        self._notification = notification_pb2_grpc.NotificationServiceStub(notification)
        self._call = call_pb2_grpc.CallServiceStub(call)

    def handlers(self) -> Mapping[str, JobHandler]:
        return {NOTIFY: self._notify, CALL: self._start_call}

    async def send(self, job: Job, kind: str, group_id: str, accounts: Collection[str], expire_time: dt.datetime,
                   data: Mapping[str, str]) -> None:
        """One request to Notification. Every repeat of ``job`` has the same ID, so nobody is told twice."""
        idempotency_key_var.set(job.job_id)
        # Identifiers only: Notification writes the text. With the group, it skips people who have left by then.
        await self._notification.SendNotification(n.SendNotificationRequest(
            deduplication_id=job.job_id, account_ids=sorted(accounts), kind=kind,
            data=dict(data), expire_time=stamp(expire_time), group_id=group_id), timeout=TIMEOUT)

    async def _notify(self, session: AsyncSession, job: Job) -> None:
        request, expire_time = job.payload, dt.datetime.fromisoformat(job.payload["expire_time"])
        if expire_time <= now():
            log.warning("notification %s expired before Notification accepted it", job.job_id)
            return
        await self.send(job, request["kind"], request["group_id"], request["accounts"], expire_time,
                        {"group_id": request["group_id"]} | request["data"])

    async def _start_call(self, session: AsyncSession, job: Job) -> None:
        await self.ring(session, uuid.UUID(job.payload["trigger_id"]))

    async def ring(self, session: AsyncSession, trigger: uuid.UUID) -> str:
        """Ask Call to ring, unless it has already accepted this trigger or it is too late. Returns the call's ID."""
        # Locked, so the job and the request that wants the answer at once ask one after the other.
        request = await session.get(EventCall, trigger, with_for_update=True, populate_existing=True)
        if request is None or request.call_id:
            return request.call_id or "" if request else ""
        if request.expire_time <= now():
            log.warning("call %s expired before Call accepted it", trigger)
            return ""
        group_id = await session.scalar(select(Event.group_id).where(Event.event_id == request.event_id))
        # A stored request acts for nobody: it names the account itself.
        actor_var.set(None)
        idempotency_key_var.set(str(trigger))
        reply = await self._call.StartEventCall(call_pb2.StartEventCallRequest(
            group_id=str(group_id), event_id=str(request.event_id), account_id=request.account_id,
            kind=_KINDS[request.call_kind], trigger_id=str(trigger)), timeout=TIMEOUT)
        request.call_id = reply.call.call_id
        return request.call_id
