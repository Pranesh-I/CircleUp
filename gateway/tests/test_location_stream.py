"""CU-071 and CU-072: the live location WebSocket, over a real uvicorn server and mTLS backends."""
from __future__ import annotations

import asyncio
import contextlib
import json
import secrets
import socket
import time

import pytest
import uvicorn
from websockets.asyncio.client import connect
from websockets.exceptions import ConnectionClosed, InvalidStatus

from circleup.identity.v1 import identity_pb2, identity_pb2_grpc
from circleup.location.v1 import location_pb2, location_pb2_grpc
from circleup_gateway.app import create_app
from circleup_gateway.backends import Backends
from circleup_gateway.config import GatewaySettings
from circleup_grpc import PermissionDenied, Unauthenticated, current_actor, secure_channel
from circleup_grpc.testing import client_tls, serve, signed_actor

ACTIVE, SUSPENDED = identity_pb2.ACCOUNT_STATUS_ACTIVE, identity_pb2.ACCOUNT_STATUS_SUSPENDED
PATH = "/v1/groups/g1/location/live/stream"


class Identity(identity_pb2_grpc.IdentityServiceServicer):
    def __init__(self, pki):
        self.pki, self.status, self.signed_out, self.down, self.checks = pki, ACTIVE, None, False, []

    async def ResolvePrincipal(self, request, context):
        if not request.access_token.startswith("token-"):
            raise Unauthenticated("Token rejected")
        account = request.access_token.removeprefix("token-")
        return identity_pb2.ResolvePrincipalResponse(
            principal=identity_pb2.Principal(subject=f"s-{account}", account_id=account, status=self.status),
            signed_principal=signed_actor(self.pki, account).token)

    async def CheckEligibilityBatch(self, request, context):
        self.checks.append([c.account_id for c in request.checks])
        if self.down:
            await asyncio.sleep(30)
        result = identity_pb2.CheckEligibilityResponse(status=self.status)
        if self.signed_out:
            result.sessions_valid_after.FromNanoseconds(int(self.signed_out * 1e9))
        return identity_pb2.CheckEligibilityBatchResponse(results=[result for _ in request.checks])


class Location(location_pb2_grpc.LocationServiceServicer):
    def __init__(self):
        self.changes: asyncio.Queue = asyncio.Queue()
        self.watching, self.seen = 0, []

    async def WatchLiveLocations(self, request, context):
        self.seen.append((current_actor().account_id, request.group_id))
        self.watching += 1
        try:
            while True:
                change = await self.changes.get()
                if isinstance(change, Exception):
                    raise change
                yield change
        finally:
            self.watching -= 1

    def move(self, session_id: str, latitude: float, account_id: str = "a2") -> None:
        self.changes.put_nowait(location_pb2.WatchLiveLocationsResponse(updated=location_pb2.LiveLocation(
            account_id=account_id, session_id=session_id, position=location_pb2.Position(latitude=latitude, longitude=0))))


class Stage:
    def __init__(self, identity, location, port):
        self.identity, self.location, self.port = identity, location, port

    def open(self, token: str | None = "token-a1", **options):
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        return connect(f"ws://127.0.0.1:{self.port}{PATH}", additional_headers=headers, **options)


@pytest.fixture
async def stage(pki):
    identity, location, tls = Identity(pki), Location(), client_tls("api-gateway", pki)
    async with (
        serve("identity-svc", [lambda s: identity_pb2_grpc.add_IdentityServiceServicer_to_server(identity, s)], pki) as i,
        serve("location-svc", [lambda s: location_pb2_grpc.add_LocationServiceServicer_to_server(location, s)], pki) as loc,
    ):
        ports = {"identity-svc": i, "location-svc": loc}
        backends = Backends(lambda s: secure_channel(s, tls, host="127.0.0.1", port=ports.get(s, 1)))
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            server = uvicorn.Server(uvicorn.Config(create_app(GatewaySettings(), backends), log_config=None,
                                                   timeout_graceful_shutdown=1))
            task = asyncio.create_task(server.serve(sockets=[listener]))
            while not server.started:
                await asyncio.sleep(0.01)
            yield Stage(identity, location, listener.getsockname()[1])
            server.should_exit = True
            await task


async def frame(websocket, seconds: float = 3) -> dict:
    return json.loads(await asyncio.wait_for(websocket.recv(), seconds))


async def ending(websocket) -> tuple[dict, int, float]:
    """The error frame, the close code and the time of the end."""
    last = {}
    try:
        async with asyncio.timeout(8):
            while True:
                last = json.loads(await websocket.recv())
    except ConnectionClosed as closed:
        return last["error"], closed.rcvd.code, time.monotonic()


async def test_positions_and_ends_are_relayed_for_the_signed_in_account(stage):
    async with stage.open() as websocket:
        stage.location.move("s1", 0)
        update = await frame(websocket)
        assert update["updated"]["sessionId"] == "s1"
        assert update["updated"]["position"]["latitude"] == 0  # zero is a latitude, not a missing one
        await websocket.send("whatever a client sends is ignored")
        stage.location.changes.put_nowait(location_pb2.WatchLiveLocationsResponse(ended_session_id="s1"))
        assert await frame(websocket) == {"endedSessionId": "s1"}
        assert stage.location.seen == [("a1", "g1")]
    async with asyncio.timeout(3):
        while stage.location.watching:  # leaving ends the stream in Location
            await asyncio.sleep(0.01)


@pytest.mark.parametrize(("token", "status", "reason"), [(None, 401, "UNAUTHENTICATED"), ("wrong", 401, "UNAUTHENTICATED")])
async def test_no_connection_without_a_valid_token(stage, token, status, reason):
    with pytest.raises(InvalidStatus) as info:
        async with stage.open(token):
            pass
    assert info.value.response.status_code == status
    assert json.loads(info.value.response.body)["error"]["reason"] == reason
    assert stage.location.seen == []


async def test_a_refusal_by_location_reaches_the_client_with_its_reason(stage):
    stage.location.changes.put_nowait(PermissionDenied("You are not a member of this group", reason="NOT_A_MEMBER"))
    async with stage.open() as websocket:
        error, code, _ = await ending(websocket)
    assert (error["code"], error["reason"], code) == ("PERMISSION_DENIED", "NOT_A_MEMBER", 1008)


async def test_a_suspended_account_is_cut_within_five_seconds(stage):
    async with stage.open() as websocket:
        await asyncio.sleep(1.5)
        stage.identity.status = SUSPENDED
        committed = time.monotonic()
        error, code, ended = await ending(websocket)
    assert (error["reason"], code) == ("ACCOUNT_NOT_ACTIVE", 1008) and ended - committed < 5


async def test_signing_out_everywhere_cuts_older_connections_only(stage):
    async with stage.open() as old:
        await asyncio.sleep(0.2)
        stage.identity.signed_out = time.time()
        await asyncio.sleep(0.2)
        async with stage.open() as new:
            assert (await ending(old))[0]["reason"] == "ACCOUNT_NOT_ACTIVE"
            await asyncio.sleep(1.5)
            stage.location.changes = asyncio.Queue()
            await new.ping()
            assert new.close_code is None


async def test_connections_end_when_identity_is_silent(stage):
    async with stage.open() as websocket:
        await asyncio.sleep(1.2)
        stage.identity.down = True
        committed = time.monotonic()
        error, code, ended = await ending(websocket)
    assert (error["reason"], code) == ("UNAVAILABLE", 1013) and 1.5 < ended - committed < 5


async def test_a_lease_is_renewed_once_for_all_connections_of_an_account(stage):
    async with stage.open(), stage.open(), stage.open("token-a9"):
        await asyncio.sleep(4)
        assert stage.identity.checks[-1] == ["a1", "a9"]
        assert stage.location.watching == 3
    count = len(stage.identity.checks)
    await asyncio.sleep(1.5)
    assert len(stage.identity.checks) <= count + 1  # nobody is connected, so nothing is checked


async def test_a_client_that_does_not_read_gets_only_the_latest_and_is_cut(stage):
    """It fills every buffer, so sending blocks. The end must not wait for it, and no old positions may queue up."""
    count = 400
    async with stage.open(max_queue=1, max_size=None) as websocket:
        # About 20 MB, far more than the sockets hold. Random, because the connection compresses.
        for n in range(count):
            stage.location.move("s1", n / 10, account_id=secrets.token_hex(50_000))
        async with asyncio.timeout(30):
            while not stage.location.changes.empty():  # the gateway reads on although the client does not
                await asyncio.sleep(0.05)
        stage.identity.status = SUSPENDED
        committed = time.monotonic()
        while stage.location.watching:
            await asyncio.sleep(0.02)
            assert time.monotonic() - committed < 5
        received = 0
        with contextlib.suppress(ConnectionClosed):
            async with asyncio.timeout(20):
                while True:
                    await websocket.recv()
                    received += 1
        assert received < count
