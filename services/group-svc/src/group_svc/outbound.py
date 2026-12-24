"""Requests to other services that must not get lost.

Each is stored as a timed job in the transaction that causes it, so it exists exactly if the change does. It is
repeated until the other service accepts it, also after a restart (docs/domain-events.md, "Timed jobs").
"""
from __future__ import annotations

import uuid
from collections.abc import Mapping

import grpc
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.notification.v1 import notification_pb2, notification_pb2_grpc
from circleup_events import Job
from circleup_events.jobs import JobHandler
from circleup_grpc.context import idempotency_key_var

from .models import Group, Invitation, jobs

INVITE = "send_invitation"
#: A job holds a database connection while it waits.
TIMEOUT = 3.0


async def send_invitation(session: AsyncSession, invitation: Invitation) -> None:
    """Ask Notification to deliver ``invitation``, if ``session`` commits. The address stays out of the job."""
    await jobs.schedule(session, INVITE, str(invitation.invitation_id), invitation.create_time,
                        {"invitation_id": str(invitation.invitation_id)})


class Outbound:
    def __init__(self, notification: grpc.aio.Channel) -> None:
        self._notification = notification_pb2_grpc.NotificationServiceStub(notification)

    def handlers(self) -> Mapping[str, JobHandler]:
        return {INVITE: self._invite}

    async def _invite(self, session: AsyncSession, job: Job) -> None:
        key = uuid.UUID(job.payload["invitation_id"])
        # Not locked: the invited person and the owner do not wait for Notification.
        found = (await session.execute(
            select(Invitation.channel, Invitation.address, Invitation.expire_time, Group.name,
                   Invitation.expire_time <= func.clock_timestamp())
            .join(Group, Group.group_id == Invitation.group_id)
            .where(Invitation.invitation_id == key))).one_or_none()
        if found is None or found.address is None:
            return  # answered or withdrawn
        channel, address, expire_time, group_name, expired = found
        if not expired:
            request = notification_pb2.SendDirectMessageRequest(
                deduplication_id=job.job_id, kind=notification_pb2.NOTIFICATION_KIND_GROUP_INVITATION,
                data={"invitation_id": str(key), "group_name": group_name}, expire_time=expire_time)
            setattr(request, "email" if channel == "EMAIL" else "phone", address)
            idempotency_key_var.set(job.job_id)
            await self._notification.SendDirectMessage(request, timeout=TIMEOUT)
        await session.execute(update(Invitation).where(Invitation.invitation_id == key).values(address=None))
