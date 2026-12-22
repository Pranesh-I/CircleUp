"""What Group asks Identity: account state, age eligibility and one display name."""
from __future__ import annotations

import logging
from collections.abc import Awaitable, Sequence

import grpc

from circleup.identity.v1 import identity_pb2, identity_pb2_grpc
from circleup_grpc import Unavailable

log = logging.getLogger("group_svc.identity")

Check = identity_pb2.CheckEligibilityRequest
Eligibility = identity_pb2.CheckEligibilityResponse


def is_active(eligibility: Eligibility) -> bool:
    return eligibility.status == identity_pb2.ACCOUNT_STATUS_ACTIVE


class IdentityClient:
    """Every failure becomes Unavailable, so a missing answer never looks like permission."""

    def __init__(self, channel: grpc.aio.Channel) -> None:
        self._stub = identity_pb2_grpc.IdentityServiceStub(channel)

    async def check(self, account_id: str, ages: tuple[int | None, int | None] = (None, None)) -> Eligibility:
        request = Check(account_id=account_id, minimum_age=ages[0], maximum_age=ages[1])
        try:
            return await self._stub.CheckEligibility(request)
        except grpc.aio.AioRpcError as error:
            if error.code() == grpc.StatusCode.NOT_FOUND:
                return Eligibility()  # an unknown account is not active
            raise _unavailable(error) from error

    async def check_many(self, checks: Sequence[Check]) -> list[Eligibility]:
        reply = await _call(self._stub.CheckEligibilityBatch(identity_pb2.CheckEligibilityBatchRequest(checks=checks)))
        if len(reply.results) != len(checks):
            log.error("identity answered a different number of checks")
            raise Unavailable("Account state could not be confirmed")
        return list(reply.results)

    async def display_name(self, account_id: str) -> str:
        """Only for the inviter in an invitation preview. Empty if the account is gone."""
        reply = await _call(self._stub.GetProfilesForService(
            identity_pb2.GetProfilesForServiceRequest(account_ids=[account_id])))
        return next((p.display_name for p in reply.profiles if p.account_id == account_id), "")


async def _call[T](call: Awaitable[T]) -> T:
    try:
        return await call
    except grpc.aio.AioRpcError as error:
        raise _unavailable(error) from error


def _unavailable(error: grpc.aio.AioRpcError) -> Unavailable:
    log.warning("identity call failed", extra={"grpc_code": error.code().name})
    return Unavailable("Account state could not be confirmed")
