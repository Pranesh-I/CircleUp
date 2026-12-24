"""What Group asks Identity: account state, age eligibility, display names and contact references."""
from __future__ import annotations

import logging
from collections.abc import Awaitable, Collection, Sequence

import grpc

from circleup.identity.v1 import identity_pb2, identity_pb2_grpc
from circleup_grpc import InvalidArgument, ServiceError, Unavailable, error_reason

from . import policy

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

    async def display_names(self, account_ids: Collection[str]) -> dict[str, str]:
        """Only for the inviters in invitations. An account that is gone is missing."""
        if not account_ids:
            return {}
        reply = await _call(self._stub.GetProfilesForService(
            identity_pb2.GetProfilesForServiceRequest(account_ids=sorted(account_ids))))
        return {p.account_id: p.display_name for p in reply.profiles}

    async def contact_reference(self, channel: str, address: str) -> bytes:
        """The reference of an address that the acting user invites. ``channel`` is EMAIL or PHONE."""
        request = identity_pb2.GetContactReferenceRequest(
            kind=f"CONTACT_KIND_{channel}", address=address)
        try:
            reference = (await self._stub.GetContactReference(request)).reference
        except grpc.aio.AioRpcError as error:
            if error.code() == grpc.StatusCode.INVALID_ARGUMENT:
                raise InvalidArgument(
                    "The address must be an email address, or a phone number such as +911234567890") from None
            raise _refused_or_unavailable(error) from None
        if len(reference) != 32:
            log.error("identity answered without a usable contact reference")
            raise Unavailable("The address cannot be checked at the moment")
        return reference

    async def my_contact_references(self) -> list[bytes]:
        """References of the acting user's own verified contacts."""
        try:
            reply = await self._stub.GetMyContactReferences(identity_pb2.GetMyContactReferencesRequest())
        except grpc.aio.AioRpcError as error:
            raise _refused_or_unavailable(error) from None
        return list(reply.references)


async def _call[T](call: Awaitable[T]) -> T:
    try:
        return await call
    except grpc.aio.AioRpcError as error:
        raise _unavailable(error) from error


def _refused_or_unavailable(error: grpc.aio.AioRpcError) -> ServiceError:
    if error_reason(error) == "ACCOUNT_NOT_ACTIVE":
        return policy.denied("ACCOUNT_NOT_ACTIVE")
    return _unavailable(error)


def _unavailable(error: grpc.aio.AioRpcError) -> Unavailable:
    log.warning("identity call failed", extra={"grpc_code": error.code().name})
    return Unavailable("Account state could not be confirmed")
