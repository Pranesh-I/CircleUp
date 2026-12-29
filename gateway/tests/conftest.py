"""A gateway wired to in-process Identity and Group servers over real mTLS."""
from __future__ import annotations

import asyncio

import httpx
import pytest

from circleup.group.v1 import group_pb2, group_pb2_grpc
from circleup.identity.v1 import identity_pb2, identity_pb2_grpc
from circleup_gateway.app import create_app
from circleup_gateway.backends import Backends
from circleup_gateway.config import GatewaySettings
from circleup_grpc import FailedPrecondition, Unauthenticated, current_actor, secure_channel
from circleup_grpc.context import actor_var, idempotency_key_var
from circleup_grpc.observability import request_id_var
from circleup_grpc.testing import client_tls, serve, signed_actor

pytest_plugins = ["circleup_grpc.testing"]
PRINCIPALS = {
    "good": identity_pb2.Principal(subject="s1", account_id="a1", status=identity_pb2.ACCOUNT_STATUS_ACTIVE),
    "new": identity_pb2.Principal(subject="s2"),
    "suspended": identity_pb2.Principal(subject="s3", account_id="a3", status=identity_pb2.ACCOUNT_STATUS_SUSPENDED),
    "no-status": identity_pb2.Principal(subject="s4", account_id="a4"),
    "empty": identity_pb2.Principal(),
}


class Identity(identity_pb2_grpc.IdentityServiceServicer):
    def __init__(self, pki):
        self._pki = pki

    async def ResolvePrincipal(self, request, context):
        if request.access_token not in PRINCIPALS:
            raise Unauthenticated("Token rejected")
        principal = PRINCIPALS[request.access_token]
        signed = signed_actor(self._pki, principal.account_id, principal.subject).token if principal.subject else ""
        return identity_pb2.ResolvePrincipalResponse(principal=principal, signed_principal=signed)

    async def RegisterAccount(self, request, context):
        return identity_pb2.RegisterAccountResponse(
            account=identity_pb2.Account(display_name=f"{request.display_name}/{actor_var.get().subject}"))


class Group(group_pb2_grpc.GroupServiceServicer):
    def __init__(self):
        self.seen = []

    async def GetGroup(self, request, context):
        self.seen.append((current_actor().account_id, request_id_var.get(), idempotency_key_var.get()))
        if request.group_id == "slow":
            await asyncio.sleep(30)
        if request.group_id == "crash":
            raise RuntimeError("secret detail")
        if request.group_id == "abort":
            raise FailedPrecondition("The group is not active", reason="GROUP_NOT_ACTIVE")
        return group_pb2.GetGroupResponse(group=group_pb2.Group(group_id=request.group_id, version=2**53 + 1))

    async def CreateGroup(self, request, context):
        self.seen.append((current_actor().account_id, request_id_var.get(), idempotency_key_var.get()))
        return group_pb2.CreateGroupResponse(group=group_pb2.Group(name=request.name))

    async def ListMyGroups(self, request, context):
        return group_pb2.ListMyGroupsResponse(next_page_token=f"{request.page_size}:{request.page_token}")


@pytest.fixture
async def group():
    return Group()


@pytest.fixture
async def app(pki, group):
    tls = client_tls("api-gateway", pki)
    async with (
        serve("identity-svc", [lambda s: identity_pb2_grpc.add_IdentityServiceServicer_to_server(Identity(pki), s)], pki) as i,
        serve("group-svc", [lambda s: group_pb2_grpc.add_GroupServiceServicer_to_server(group, s)], pki) as g,
    ):
        ports = {"identity-svc": i, "group-svc": g}
        # Port 1 is closed: the other six services are down.
        backends = Backends(lambda s: secure_channel(s, tls, host="127.0.0.1", port=ports.get(s, 1)))
        yield create_app(GatewaySettings(), backends)
        await backends.close()


@pytest.fixture
async def client(app):
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app), base_url="https://test",
                                 headers={"Authorization": "Bearer good"}) as c:
        yield c
