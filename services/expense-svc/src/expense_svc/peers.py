"""What Expense asks its neighbours: Group for permission, Identity for the name of the other person in a debt, and
Notification to remind somebody of one."""
from __future__ import annotations

import datetime as dt
import logging
from collections.abc import Iterable
from dataclasses import dataclass

import grpc

from circleup.common.v1 import actions_pb2
from circleup.group.v1 import group_pb2, group_pb2_grpc
from circleup.identity.v1 import identity_pb2, identity_pb2_grpc
from circleup.notification.v1 import notification_pb2, notification_pb2_grpc
from circleup_grpc import FailedPrecondition, PermissionDenied, ServiceError, Unavailable

log = logging.getLogger("expense_svc.peers")

#: Identity answers at most this many accounts at once.
BATCH = 500
#: Names are a convenience, so an answer does not wait long for them.
NAMES_TIMEOUT = 2.0
#: The group's ledger is locked meanwhile.
REMINDER_TIMEOUT = 3.0
#: A reminder that arrives later than this is not sent at all.
REMINDER_LIFETIME = dt.timedelta(hours=24)
_DENIALS: dict[str, tuple[type[ServiceError], str]] = {
    "NOT_A_MEMBER": (PermissionDenied, "You are not a member of this group"),
    "ACCOUNT_NOT_ACTIVE": (PermissionDenied, "The account is not active"),
    "AGE_NOT_ELIGIBLE": (PermissionDenied, "The age rules do not allow this"),
    "GROUP_NOT_ACTIVE": (FailedPrecondition, "The group's current state does not allow this"),
    "FEATURE_DISABLED": (FailedPrecondition, "This feature is switched off"),
}


@dataclass(frozen=True)
class Access:
    #: The group's current members. Empty for a former member, who learns nothing about them.
    members: frozenset[str]


class GroupClient:
    """Every failure becomes Unavailable, so a missing answer never looks like permission."""

    def __init__(self, channel: grpc.aio.Channel) -> None:
        self._stub = group_pb2_grpc.GroupServiceStub(channel)

    async def authorize(self, account_id: str, group_id: str, action: actions_pb2.Action) -> Access:
        """Raises the reason if Group refuses."""
        try:
            reply = await self._stub.Authorize(
                group_pb2.AuthorizeRequest(account_id=account_id, group_id=group_id, action=action))
        except grpc.aio.AioRpcError as error:
            log.warning("group call failed (%s)", error.code().name)
            raise Unavailable("Permission could not be confirmed") from error
        if not reply.allowed:
            reason = reply.denial_reason
            kind, message = _DENIALS.get(reason, (PermissionDenied, "You may not do this"))
            raise kind(message, reason=reason if reason in _DENIALS else "PERMISSION_DENIED")
        return Access(frozenset(reply.member_account_ids))


class IdentityClient:
    def __init__(self, channel: grpc.aio.Channel) -> None:
        self._stub = identity_pb2_grpc.IdentityServiceStub(channel)

    async def names(self, account_ids: Iterable[str]) -> dict[str, str]:
        """Only for the other person in the caller's own debt or settlement.

        A name that is missing, because the account was deleted or Identity does not answer, is left out.
        """
        wanted, found = sorted(set(account_ids)), {}
        try:
            for start in range(0, len(wanted), BATCH):
                reply = await self._stub.GetProfilesForService(identity_pb2.GetProfilesForServiceRequest(
                    account_ids=wanted[start:start + BATCH]), timeout=NAMES_TIMEOUT)
                found.update({p.account_id: p.display_name for p in reply.profiles})
        except grpc.aio.AioRpcError as error:
            log.warning("identity call failed (%s); names are left out", error.code().name)
        return found


class NotificationClient:
    def __init__(self, channel: grpc.aio.Channel) -> None:
        self._stub = notification_pb2_grpc.NotificationServiceStub(channel)

    async def remind(self, occasion: str, group_id: str, creditor: str, debtor: str, amount: str) -> None:
        """Ask for the delivery of a payment reminder. Once for each ``occasion``, also if it is repeated."""
        request = notification_pb2.SendNotificationRequest(
            deduplication_id=occasion, account_ids=[debtor], kind=notification_pb2.NOTIFICATION_KIND_SETTLEMENT_CHANGED,
            group_id=group_id, data={"group_id": group_id, "creditor_id": creditor, "amount": amount})
        request.expire_time.FromDatetime(dt.datetime.now(dt.timezone.utc) + REMINDER_LIFETIME)
        try:
            await self._stub.SendNotification(request, timeout=REMINDER_TIMEOUT)
        except grpc.aio.AioRpcError as error:
            log.warning("notification call failed (%s)", error.code().name)
            raise Unavailable("The reminder could not be sent") from error
