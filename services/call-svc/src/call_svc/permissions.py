"""What Call asks Group. Every failure becomes Unavailable, so a missing answer never looks like permission."""
from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import Mapping, Sequence
from dataclasses import dataclass

import grpc

from circleup.common.v1 import actions_pb2 as a
from circleup.group.v1 import group_pb2 as g
from circleup.group.v1 import group_pb2_grpc
from circleup_grpc import FailedPrecondition, PermissionDenied, ServiceError, Unavailable

from .models import MAX_SEATS, MAX_SECONDS

#: The approved five-second budget (docs/requirements/business-rules-v1.md).
LEASE_SECONDS = 3.0
RENEW_SECONDS = 1.0
CHECK_TIMEOUT = 1.0
#: The most that AuthorizeSessions accepts.
BATCH = 500
#: Being in a call needs what joining needs: an ACTIVE group, the feature and a current member in the age range.
SEATED = a.ACTION_CALL_JOIN

log = logging.getLogger("call_svc.permissions")
_FAILED_STATE = {"GROUP_NOT_ACTIVE": "The group's current state does not allow this",
                 "FEATURE_DISABLED": "This feature is switched off"}
_DENIED = {"NOT_A_MEMBER": "You are not a member of this group", "ACCOUNT_NOT_ACTIVE": "The account is not active",
           "AGE_NOT_ELIGIBLE": "The age rules do not allow this"}


def denied(reason: str) -> ServiceError:
    if reason in _FAILED_STATE:
        return FailedPrecondition(_FAILED_STATE[reason], reason=reason)
    return PermissionDenied(_DENIED.get(reason, "This is not allowed"), reason=reason if reason in _DENIED else None)


def unconfirmed() -> Unavailable:
    return Unavailable("Permission could not be confirmed")


@dataclass(frozen=True)
class Limits:
    """The group's current limits, never above the approved ones."""

    participants: int
    seconds: int
    revision: int

    @classmethod
    def of(cls, reply: g.AuthorizeResponse) -> Limits:
        def within(field: str, most: int) -> int:
            return min(max(getattr(reply.rules, field), 1), most) if reply.rules.HasField(field) else most

        return cls(within("maximum_call_participants", MAX_SEATS), within("maximum_call_duration_seconds", MAX_SECONDS),
                   reply.rules_revision)


@dataclass(frozen=True)
class Grant:
    owner: bool
    limits: Limits
    members: tuple[str, ...]


@dataclass(frozen=True)
class Answers:
    """One round of lease checks. Whatever Group did not answer in time is missing."""

    #: For (account, group): empty if allowed, else the reason.
    reasons: Mapping[tuple[str, str], str]
    #: By group.
    limits: Mapping[str, Limits]


class Permissions:
    def __init__(self, channel: grpc.aio.Channel) -> None:
        self._stub = group_pb2_grpc.GroupServiceStub(channel)

    async def require(self, account_id: str, group_id: str, action: a.Action) -> Grant:
        """What Group allows now; raises its reason, or Unavailable."""
        try:
            reply = await self._stub.Authorize(
                g.AuthorizeRequest(account_id=account_id, group_id=group_id, action=action), timeout=LEASE_SECONDS)
        except grpc.aio.AioRpcError as error:
            log.warning("group did not confirm a permission (%s)", error.code().name)
            raise unconfirmed() from None
        if not reply.allowed:
            raise denied(reply.denial_reason)
        return Grant(reply.role == g.MEMBER_ROLE_OWNER, Limits.of(reply), tuple(reply.member_account_ids))

    async def recheck(self, pairs: Sequence[tuple[str, str]]) -> Answers:
        """Current decisions about seats, and the limits of their groups. AuthorizeSessions does not return limits."""
        batches = [pairs[i:i + BATCH] for i in range(0, len(pairs), BATCH)]
        somebody = {group: account for account, group in pairs}
        decisions, limits = await asyncio.gather(
            asyncio.gather(*map(self._batch, batches)),
            asyncio.gather(*(self._limits(account, group) for group, account in somebody.items())))
        return Answers({pair: reason for answer in decisions for pair, reason in answer.items()},
                       {group: found for group, found in zip(somebody, limits, strict=True) if found})

    async def _limits(self, account_id: str, group_id: str) -> Limits | None:
        try:
            reply = await self._stub.Authorize(
                g.AuthorizeRequest(account_id=account_id, group_id=group_id, action=SEATED), timeout=CHECK_TIMEOUT)
        except grpc.aio.AioRpcError as error:
            log.warning("limits of a group were not confirmed (%s)", error.code().name)
            return None
        # Group names the limits also to a member it refuses, but not to a stranger.
        return Limits.of(reply) if reply.HasField("rules") else None

    async def _batch(self, pairs: Sequence[tuple[str, str]]) -> dict[tuple[str, str], str]:
        request = g.AuthorizeSessionsRequest(sessions=[
            g.AuthorizeRequest(account_id=account, group_id=group, action=SEATED) for account, group in pairs])
        started = time.monotonic()
        try:
            reply = await self._stub.AuthorizeSessions(request, timeout=CHECK_TIMEOUT)
        except grpc.aio.AioRpcError as error:
            log.warning("lease check of %d seats failed after %.2f s (%s)", len(pairs), time.monotonic() - started,
                        error.code().name)
            return {}
        if len(reply.decisions) != len(pairs):
            log.error("group answered a different number of sessions")
            return {}
        return {pair: "" if d.allowed else d.denial_reason or "PERMISSION_DENIED"
                for pair, d in zip(pairs, reply.decisions, strict=True)}
