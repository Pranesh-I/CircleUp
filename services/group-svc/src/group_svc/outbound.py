"""Requests to other services that must not get lost.

Each is stored as a timed job in the transaction that causes it, so it exists exactly if the change does. It is
repeated until the other service accepts it, also after a restart (docs/domain-events.md, "Timed jobs").
"""
from __future__ import annotations

import datetime as dt
import uuid
from collections.abc import Mapping

import grpc
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.call.v1 import call_pb2, call_pb2_grpc
from circleup.location.v1 import location_pb2, location_pb2_grpc
from circleup.notification.v1 import notification_pb2, notification_pb2_grpc
from circleup_events import Job
from circleup_events.jobs import JobHandler
from circleup_grpc import Unavailable
from circleup_grpc.context import idempotency_key_var

from . import unread
from .identity import IdentityClient
from .models import ChatMessage, Group, Invitation, jobs

INVITE = "send_invitation"
REVOKE_SHARING = "revoke_sharing"
REVOKE_PARTICIPANTS = "revoke_participants"
#: A message that nobody could be told about for so long is no news any more.
NEWS = dt.timedelta(hours=12)
#: As much of a message as a phone shows.
PREVIEW_LENGTH = 200
#: A job holds a database connection while it waits.
TIMEOUT = 3.0


async def send_invitation(session: AsyncSession, invitation: Invitation) -> None:
    """Ask Notification to deliver ``invitation``, if ``session`` commits. The address stays out of the job."""
    await jobs.schedule(session, INVITE, str(invitation.invitation_id), invitation.create_time,
                        {"invitation_id": str(invitation.invitation_id)})


async def revoke(session: AsyncSession, key: str, reason: str, *, group_id: uuid.UUID, account_id: str = "") -> None:
    """End location sharing and calls in a group, of one person or of everybody, if ``session`` commits.

    Two jobs, so that neither service waits for the other. ``key`` names the occasion. The leases in Location and
    Call end the access within five seconds even if these requests arrive late.
    """
    now = (await session.execute(select(func.now()))).scalar_one()
    for name in (REVOKE_SHARING, REVOKE_PARTICIPANTS):
        await jobs.schedule(session, name, key, now, {"group_id": str(group_id), "account_id": account_id, "reason": reason})


class Outbound:
    def __init__(self, notification: grpc.aio.Channel, location: grpc.aio.Channel, call: grpc.aio.Channel,
                 identity: IdentityClient) -> None:
        self._identity = identity
        self._notification = notification_pb2_grpc.NotificationServiceStub(notification)
        self._location = location_pb2_grpc.LocationServiceStub(location)
        self._call = call_pb2_grpc.CallServiceStub(call)

    def handlers(self) -> Mapping[str, JobHandler]:
        return {INVITE: self._invite, REVOKE_SHARING: self._revoke_sharing, REVOKE_PARTICIPANTS: self._revoke_participants,
                unread.ANNOUNCE: self._announce}

    async def _revoke_sharing(self, session: AsyncSession, job: Job) -> None:
        idempotency_key_var.set(job.job_id)
        await self._location.RevokeSharing(location_pb2.RevokeSharingRequest(**job.payload), timeout=TIMEOUT)

    async def _revoke_participants(self, session: AsyncSession, job: Job) -> None:
        idempotency_key_var.set(job.job_id)
        await self._call.RevokeParticipants(call_pb2.RevokeParticipantsRequest(**job.payload), timeout=TIMEOUT)

    async def _announce(self, session: AsyncSession, job: Job) -> None:
        """Tell the members who have not seen a message. Notification knows who does not want names and words shown."""
        message = await session.get(ChatMessage, uuid.UUID(job.payload["message_id"]))
        if message is None or message.text is None or message.create_time + NEWS <= dt.datetime.now(dt.timezone.utc):
            return
        people = await unread.audience(session, message)
        if not people:
            return
        group = await session.get_one(Group, message.group_id)
        try:
            author = (await self._identity.display_names({message.account_id})).get(message.account_id, "")
        except Unavailable:
            author = ""  # The news matters more than the name.
        words = f"\N{CAMERA} {message.text or 'Photo'}" if message.photo_id else message.text
        text = words if len(words) <= PREVIEW_LENGTH else words[:PREVIEW_LENGTH - 1] + "…"
        group_id = str(message.group_id)
        idempotency_key_var.set(job.job_id)
        await self._notification.SendNotification(notification_pb2.SendNotificationRequest(
            deduplication_id=job.job_id, account_ids=people, kind=notification_pb2.NOTIFICATION_KIND_CHAT_MESSAGE,
            data={"group_id": group_id, "group_name": group.name, "author_name": author, "text": text},
            expire_time=message.create_time + NEWS, group_id=group_id), timeout=TIMEOUT)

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
