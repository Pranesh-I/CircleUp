"""What Event asks Group: may this account do this now, and who is in the group?"""
from __future__ import annotations

import logging
from collections.abc import Iterable
from dataclasses import dataclass

import grpc

from circleup.common.v1 import actions_pb2
from circleup.group.v1 import group_pb2, group_pb2_grpc
from circleup_grpc import FailedPrecondition, PermissionDenied, ServiceError, Unavailable

log = logging.getLogger("event_svc.group")

_DENIALS: dict[str, tuple[type[ServiceError], str]] = {
    "NOT_A_MEMBER": (PermissionDenied, "You are not a member of this group"),
    "ACCOUNT_NOT_ACTIVE": (PermissionDenied, "The account is not active"),
    "AGE_NOT_ELIGIBLE": (PermissionDenied, "The age rules do not allow this"),
    "GROUP_NOT_ACTIVE": (FailedPrecondition, "The group's current state does not allow this"),
    "FEATURE_DISABLED": (FailedPrecondition, "This feature is switched off"),
}


@dataclass(frozen=True)
class Access:
    is_owner: bool
    #: False in a pending or restricted group.
    active: bool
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
            log.warning("group call failed", extra={"grpc_code": error.code().name})
            raise Unavailable("Permission could not be confirmed") from error
        if not reply.allowed:
            raise denied(reply.denial_reason)
        return Access(reply.role == group_pb2.MEMBER_ROLE_OWNER, reply.group_status == group_pb2.GROUP_STATUS_ACTIVE,
                      frozenset(reply.member_account_ids))

    async def look(self, accounts: Iterable[str], group_id: str) -> Access | None:
        """The group as the first of ``accounts`` that may see its events sees it. None if none of them may.

        For work without a caller. The person it would act for may have left, so others are asked about too.
        """
        for account_id in accounts:
            try:
                return await self.authorize(account_id, group_id, actions_pb2.ACTION_EVENT_VIEW)
            except (PermissionDenied, FailedPrecondition):
                continue
        return None


def denied(reason: str) -> ServiceError:
    kind, message = _DENIALS.get(reason, (PermissionDenied, "You may not do this"))
    return kind(message, reason=reason if reason in _DENIALS else "PERMISSION_DENIED")
