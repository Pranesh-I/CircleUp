"""What Location asks Group. Every failure becomes Unavailable, so a missing answer never looks like permission."""
from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import Sequence

import grpc

from circleup.common.v1 import actions_pb2 as a
from circleup.group.v1 import group_pb2 as g
from circleup.group.v1 import group_pb2_grpc
from circleup_grpc import FailedPrecondition, PermissionDenied, ServiceError, Unavailable

#: The approved five-second budget (docs/requirements/business-rules-v1.md).
LEASE_SECONDS = 3.0
RENEW_SECONDS = 1.0
CHECK_TIMEOUT = 1.0
#: The most that AuthorizeSessions accepts.
BATCH = 500

#: Live positions need an ACTIVE group, the feature and a current member in the age range. That is what Group
#: requires for sharing. ACTION_LOCATION_VIEW is weaker: it also allows the pins of a group that is not active.
LIVE = a.ACTION_LOCATION_SHARE

log = logging.getLogger("location_svc.permissions")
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


class Permissions:
    def __init__(self, channel: grpc.aio.Channel) -> None:
        self._stub = group_pb2_grpc.GroupServiceStub(channel)

    async def require(self, account_id: str, group_id: str, action: a.Action) -> None:
        """Return if Group allows it now; raise its reason, or Unavailable."""
        try:
            reply = await self._stub.Authorize(
                g.AuthorizeRequest(account_id=account_id, group_id=group_id, action=action), timeout=LEASE_SECONDS)
        except grpc.aio.AioRpcError as error:
            log.warning("group did not confirm a permission (%s)", error.code().name)
            raise unconfirmed() from None
        if not reply.allowed:
            raise denied(reply.denial_reason)

    async def recheck(self, pairs: Sequence[tuple[str, str]]) -> dict[tuple[str, str], str]:
        """Current decisions about live access for (account, group): empty if allowed, else the reason.

        A pair is missing if Group did not answer in time: nothing is renewed, nothing is denied.
        """
        batches = [pairs[i:i + BATCH] for i in range(0, len(pairs), BATCH)]
        answers = await asyncio.gather(*map(self._batch, batches))
        return {pair: reason for answer in answers for pair, reason in answer.items()}

    async def _batch(self, pairs: Sequence[tuple[str, str]]) -> dict[tuple[str, str], str]:
        request = g.AuthorizeSessionsRequest(sessions=[
            g.AuthorizeRequest(account_id=account, group_id=group, action=LIVE) for account, group in pairs])
        started = time.monotonic()
        try:
            reply = await self._stub.AuthorizeSessions(request, timeout=CHECK_TIMEOUT)
        except grpc.aio.AioRpcError as error:
            log.warning("lease check of %d sessions failed after %.2f s (%s)", len(pairs), time.monotonic() - started,
                        error.code().name)
            return {}
        if len(reply.decisions) != len(pairs):
            log.error("group answered a different number of sessions")
            return {}
        return {pair: "" if d.allowed else d.denial_reason or "PERMISSION_DENIED"
                for pair, d in zip(pairs, reply.decisions, strict=True)}
