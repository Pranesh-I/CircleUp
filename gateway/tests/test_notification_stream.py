"""CU-092: the notification WebSocket, over a real uvicorn server and mTLS backends."""
from __future__ import annotations

import asyncio
import json
import logging
import socket
import time
from collections import defaultdict

import pytest
import uvicorn
from websockets.asyncio.client import connect
from websockets.exceptions import ConnectionClosed, InvalidStatus

from circleup.identity.v1 import identity_pb2, identity_pb2_grpc
from circleup.notification.v1 import notification_pb2, notification_pb2_grpc
from circleup_gateway.app import create_app
from circleup_gateway.backends import Backends
from circleup_gateway.config import GatewaySettings
from circleup_grpc import Unauthenticated, Unavailable, current_actor, secure_channel
from circleup_grpc.testing import client_tls, serve, signed_actor


class Identity(identity_pb2_grpc.IdentityServiceServicer):
    def __init__(self, pki):
        self.pki, self.status, self.down = pki, identity_pb2.ACCOUNT_STATUS_ACTIVE, False

    async def ResolvePrincipal(self, request, context):
        if not request.access_token.startswith("token-"):
            raise Unauthenticated("Token rejected")
        account = request.access_token.removeprefix("token-")
        return identity_pb2.ResolvePrincipalResponse(
            principal=identity_pb2.Principal(subject=f"s-{account}", account_id=account, status=self.status),
            signed_principal=signed_actor(self.pki, account).token)

    async def CheckEligibilityBatch(self, request, context):
        if self.down:
            raise Unavailable("down")
        return identity_pb2.CheckEligibilityBatchResponse(
            results=[identity_pb2.CheckEligibilityResponse(status=self.status) for _ in request.checks])


class Notifications(notification_pb2_grpc.NotificationServiceServicer):
    def __init__(self):
        #: One for each account, as the real service only streams the caller's own.
        self.queues: defaultdict[str, asyncio.Queue] = defaultdict(asyncio.Queue)
        self.watching, self.seen = 0, []

    async def WatchNotifications(self, request, context):
        account = current_actor().account_id
        self.seen.append(account)
        self.watching += 1
        try:
            while True:
                found = await self.queues[account].get()
                if isinstance(found, Exception):
                    raise found
                yield notification_pb2.WatchNotificationsResponse(notification=found)
        finally:
            self.watching -= 1


class Stage:
    def __init__(self, identity, service, port):
        self.identity, self.service, self.port = identity, service, port

    def open(self, token: str | None = "token-a1"):
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        return connect(f"ws://127.0.0.1:{self.port}/v1/me/notifications/stream", additional_headers=headers)

    async def watched(self, count: int) -> None:
        async with asyncio.timeout(5):
            while self.service.watching != count:
                await asyncio.sleep(0.02)


@pytest.fixture
async def stage(pki):
    identity, service, tls = Identity(pki), Notifications(), client_tls("api-gateway", pki)
    async with (
        serve("identity-svc", [lambda s: identity_pb2_grpc.add_IdentityServiceServicer_to_server(identity, s)], pki) as i,
        serve("notification-svc", [
            lambda s: notification_pb2_grpc.add_NotificationServiceServicer_to_server(service, s)], pki) as n,
    ):
        ports = {"identity-svc": i, "notification-svc": n}
        backends = Backends(lambda s: secure_channel(s, tls, host="127.0.0.1", port=ports.get(s, 1)))
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            server = uvicorn.Server(uvicorn.Config(create_app(GatewaySettings(), backends), log_config=None,
                                                   timeout_graceful_shutdown=1))
            task = asyncio.create_task(server.serve(sockets=[listener]))
            while not server.started:
                await asyncio.sleep(0.01)
            yield Stage(identity, service, listener.getsockname()[1])
            server.should_exit = True
            await task
        await backends.close()


async def ending(websocket) -> tuple[dict, int]:
    last = {}
    try:
        async with asyncio.timeout(8):
            while True:
                last = json.loads(await websocket.recv())
    except ConnectionClosed as closed:
        return last["error"], closed.rcvd.code


async def test_notifications_are_relayed_for_the_signed_in_account(stage):
    async with stage.open() as websocket:
        stage.service.queues["a1"].put_nowait(notification_pb2.Notification(
            notification_id="n1", kind=notification_pb2.NOTIFICATION_KIND_EVENT_REMINDER, title="T", data={"event_id": "e"}))
        async with asyncio.timeout(5):
            frame = json.loads(await websocket.recv())
        assert frame == {"notification": {"notificationId": "n1", "kind": "NOTIFICATION_KIND_EVENT_REMINDER", "title": "T",
                                          "body": "", "data": {"event_id": "e"}, "read": False}}
        await websocket.send("ignored")
        assert stage.service.seen == ["a1"]
    await stage.watched(0)  # closing the socket ends the stream in the service


async def test_two_people_receive_only_their_own_and_nothing_private_is_logged(stage, caplog):
    caplog.set_level(logging.INFO)  # as the gateway runs

    def private(name: str) -> notification_pb2.Notification:
        return notification_pb2.Notification(notification_id=name, title=f"title-{name}", body=f"body-{name}",
                                             data={"event_id": f"data-{name}"})

    async with stage.open("token-a1") as first, stage.open("token-b2") as second:
        await stage.watched(2)
        for account, name in (("a1", "one"), ("b2", "two"), ("a1", "three")):
            stage.service.queues[account].put_nowait(private(name))
        async with asyncio.timeout(5):
            mine = [json.loads(await first.recv())["notification"]["notificationId"] for _ in range(2)]
            other = json.loads(await second.recv())["notification"]["notificationId"]
        assert (mine, other) == (["one", "three"], "two")
        for websocket in (first, second):
            with pytest.raises(TimeoutError):
                async with asyncio.timeout(0.5):
                    await websocket.recv()
    await stage.watched(0)
    assert sorted(stage.service.seen) == ["a1", "b2"]
    logged = "\n".join(f"{r.getMessage()} {r.__dict__}" for r in caplog.records)
    assert "notifications/stream" in logged, "the logs were captured"
    for text in ("token-a1", "token-b2", "title-", "body-", "data-"):
        assert text not in logged


async def test_who_may_not_connect(stage):
    for token in (None, "wrong"):
        with pytest.raises(InvalidStatus) as info:
            async with stage.open(token):
                pass
        assert info.value.response.status_code == 401
    stage.identity.status = identity_pb2.ACCOUNT_STATUS_SUSPENDED
    with pytest.raises(InvalidStatus) as info:
        async with stage.open():
            pass
    assert info.value.response.status_code == 403 and stage.service.seen == []


@pytest.mark.parametrize(("cause", "reason", "code"), [
    ("suspended", "ACCOUNT_NOT_ACTIVE", 1008), ("identity down", "UNAVAILABLE", 1013), ("service", "UNAVAILABLE", 1013)])
async def test_the_connection_ends_within_five_seconds(stage, cause, reason, code):
    async with stage.open() as websocket:
        await stage.watched(1)
        started = time.monotonic()
        if cause == "suspended":
            stage.identity.status = identity_pb2.ACCOUNT_STATUS_SUSPENDED
        elif cause == "identity down":
            stage.identity.down = True
        else:
            stage.service.queues["a1"].put_nowait(Unavailable("Too many notifications are waiting"))
        error, closed = await ending(websocket)
        assert (error["reason"], closed) == (reason, code) and time.monotonic() - started < 5
    await stage.watched(0)
