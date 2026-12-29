"""Ending a suspended person's location sharing and calls (CU-062).

The requests are stored as timed jobs in the transaction that suspends the account and repeated until Location and Call
accept them, also after a restart. The account is refused everywhere from the next decision on, and the leases in
Location and Call end active sessions within five seconds, even if these requests arrive late.
"""
from __future__ import annotations

import uuid
from collections.abc import Mapping

import grpc
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.call.v1 import call_pb2, call_pb2_grpc
from circleup.location.v1 import location_pb2, location_pb2_grpc
from circleup_events import Job
from circleup_events.jobs import JobHandler
from circleup_grpc.context import idempotency_key_var

from .models import jobs

REVOKE_SHARING = "revoke_sharing"
REVOKE_PARTICIPANTS = "revoke_participants"
#: A job holds a database connection while it waits.
TIMEOUT = 3.0


async def revoke_everywhere(session: AsyncSession, account_id: uuid.UUID, reason: str) -> None:
    """End the account's sharing and calls in every group, if ``session`` commits.

    Two jobs, so that neither service waits for the other, under a new key, so that each suspension has its own.
    """
    now, key = (await session.execute(select(func.now()))).scalar_one(), f"{account_id}:{uuid.uuid4()}"
    for name in (REVOKE_SHARING, REVOKE_PARTICIPANTS):
        await jobs.schedule(session, name, key, now, {"account_id": str(account_id), "reason": reason})


class Revocations:
    def __init__(self, location: grpc.aio.Channel, call: grpc.aio.Channel) -> None:
        self._location = location_pb2_grpc.LocationServiceStub(location)
        self._call = call_pb2_grpc.CallServiceStub(call)

    def handlers(self) -> Mapping[str, JobHandler]:
        return {REVOKE_SHARING: self._sharing, REVOKE_PARTICIPANTS: self._participants}

    async def _sharing(self, session: AsyncSession, job: Job) -> None:
        idempotency_key_var.set(job.job_id)
        await self._location.RevokeSharing(location_pb2.RevokeSharingRequest(**job.payload), timeout=TIMEOUT)

    async def _participants(self, session: AsyncSession, job: Job) -> None:
        idempotency_key_var.set(job.job_id)
        await self._call.RevokeParticipants(call_pb2.RevokeParticipantsRequest(**job.payload), timeout=TIMEOUT)
