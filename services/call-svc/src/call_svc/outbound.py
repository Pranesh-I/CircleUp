"""Ringing (CU-103). The request to Notification is stored with the call and repeated until it is accepted.

It is dropped once nobody needs to be rung any more: the call has ended, or it has rung long enough. The jobs hold
only the call's ID; who still has to be rung is read when the request is sent.
"""
from __future__ import annotations

import datetime as dt
import uuid
from collections.abc import Mapping

import grpc
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.notification.v1 import notification_pb2 as n
from circleup.notification.v1 import notification_pb2_grpc
from circleup_events import Job
from circleup_events.jobs import JobHandler
from circleup_grpc.context import idempotency_key_var

from .models import ENDED, RINGING, Call, CallParticipant, jobs
from .store import ENDED_NOTICE, RING, database_time
from .values import timestamp

#: A job holds a database connection while it waits.
TIMEOUT = 3.0
#: An app that did not hear within this time that the call is over no longer rings anyway.
NOTICE_LIFETIME = dt.timedelta(minutes=1)


class Outbound:
    def __init__(self, notification: grpc.aio.Channel) -> None:
        self._stub = notification_pb2_grpc.NotificationServiceStub(notification)

    def handlers(self) -> Mapping[str, JobHandler]:
        return {RING: self._ring, ENDED_NOTICE: self._ended}

    async def _ring(self, session: AsyncSession, job: Job) -> None:
        call = await self._call(session, job)
        if call is not None and call.status != ENDED and call.ring_until > await database_time(session):
            await self._send(session, job, call, n.NOTIFICATION_KIND_INCOMING_CALL, call.ring_until)

    async def _ended(self, session: AsyncSession, job: Job) -> None:
        """Tell the people who did not answer, so that their apps stop ringing."""
        call = await self._call(session, job)
        if call is None or call.end_time is None:
            return
        # A ring request that is on its way must arrive first. After this one it finds the call ended.
        await session.execute(select(jobs.table.c.job_id).where(
            jobs.table.c.name == RING, jobs.table.c.payload["call_id"].astext == str(call.call_id)).with_for_update())
        expires = call.end_time + NOTICE_LIFETIME
        if expires > await database_time(session):
            await self._send(session, job, call, n.NOTIFICATION_KIND_CALL_ENDED, expires)

    @staticmethod
    async def _call(session: AsyncSession, job: Job) -> Call | None:
        # Not locked: nobody who leaves or is removed waits for Notification.
        return await session.get(Call, uuid.UUID(job.payload["call_id"]))

    async def _send(self, session: AsyncSession, job: Job, call: Call, kind: n.NotificationKind, expires: dt.datetime) -> None:
        accounts = (await session.execute(select(CallParticipant.account_id).where(
            CallParticipant.call_id == call.call_id, CallParticipant.status == RINGING)
            .order_by(CallParticipant.account_id))).scalars().all()
        if not accounts:
            return
        data = {"group_id": str(call.group_id), "call_id": str(call.call_id), "call_kind": call.kind}
        if call.event_id:
            data["event_id"] = call.event_id
        elif kind == n.NOTIFICATION_KIND_INCOMING_CALL and call.initiator_account_id:
            data["caller_id"] = call.initiator_account_id  # Notification shows the name, and does not list the ID
        idempotency_key_var.set(job.job_id)
        await self._stub.SendNotification(n.SendNotificationRequest(
            deduplication_id=job.job_id, account_ids=accounts, kind=kind, group_id=str(call.group_id),
            data=data, expire_time=timestamp(expires)), timeout=TIMEOUT)
