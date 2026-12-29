"""What Notification asks its neighbours: Group whether somebody is still a member, Identity for verified addresses,
and both for the names in the push message about a call."""
from __future__ import annotations

import logging

import grpc

from circleup.common.v1 import actions_pb2
from circleup.group.v1 import group_pb2, group_pb2_grpc
from circleup.identity.v1 import identity_pb2, identity_pb2_grpc

log = logging.getLogger("notification_svc.peers")

#: A job holds a database connection while it waits.
TIMEOUT = 3.0
#: Names are only an extra. A phone must not ring later because of them.
NAME_TIMEOUT = 1.0
_KINDS = {"EMAIL": identity_pb2.CONTACT_KIND_EMAIL, "SMS": identity_pb2.CONTACT_KIND_PHONE}


class PeerUnavailable(Exception):
    """No answer. Nothing is delivered on a guess: the caller tries again later."""


class GroupClient:
    def __init__(self, channel: grpc.aio.Channel) -> None:
        self._stub = group_pb2_grpc.GroupServiceStub(channel)

    async def may_see(self, account_id: str, group_id: str) -> bool:
        """Whether the account is a member who may see this group now."""
        try:
            reply = await self._stub.Authorize(group_pb2.AuthorizeRequest(
                account_id=account_id, group_id=group_id, action=actions_pb2.ACTION_GROUP_VIEW), timeout=TIMEOUT)
        except grpc.aio.AioRpcError as error:
            log.warning("group call failed (%s)", error.code().name)
            raise PeerUnavailable("GROUP_UNAVAILABLE") from None
        return reply.allowed

    async def name(self, group_id: str) -> str:
        """Empty if it is not known in time."""
        try:
            reply = await self._stub.GetGroupName(group_pb2.GetGroupNameRequest(group_id=group_id), timeout=NAME_TIMEOUT)
        except grpc.aio.AioRpcError as error:
            log.warning("no group name (%s)", error.code().name)
            return ""
        return reply.name


class IdentityClient:
    def __init__(self, channel: grpc.aio.Channel) -> None:
        self._stub = identity_pb2_grpc.IdentityServiceStub(channel)

    async def verified_address(self, account_id: str, channel: str) -> str | None:
        """The verified email address or phone number of an active account, the oldest if there are several."""
        try:
            reply = await self._stub.GetDeliveryContacts(
                identity_pb2.GetDeliveryContactsRequest(account_ids=[account_id]), timeout=TIMEOUT)
        except grpc.aio.AioRpcError as error:
            log.warning("identity call failed (%s)", error.code().name)
            raise PeerUnavailable("IDENTITY_UNAVAILABLE") from None
        return next((c.address for c in reply.contacts if c.account_id == account_id and c.kind == _KINDS[channel]), None)

    async def name(self, account_id: str) -> str:
        """Empty if it is not known in time."""
        try:
            reply = await self._stub.GetProfilesForService(
                identity_pb2.GetProfilesForServiceRequest(account_ids=[account_id]), timeout=NAME_TIMEOUT)
        except grpc.aio.AioRpcError as error:
            log.warning("no caller name (%s)", error.code().name)
            return ""
        return next((p.display_name for p in reply.profiles if p.account_id == account_id), "")
