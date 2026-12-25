"""CU-104: LiveKit's webhook passes the gateway unchanged. Call verifies the signature."""
from __future__ import annotations

import httpx
import pytest

from circleup.call.v1 import call_pb2, call_pb2_grpc
from circleup_gateway.app import create_app
from circleup_gateway.backends import Backends
from circleup_gateway.config import GatewaySettings
from circleup_grpc import Unauthenticated, secure_channel
from circleup_grpc.context import actor_var
from circleup_grpc.testing import client_tls, serve

PATH = "/v1/webhooks/livekit"


class Call(call_pb2_grpc.CallServiceServicer):
    def __init__(self):
        self.seen = []

    async def HandleProviderEvent(self, request, context):
        self.seen.append((request.body, request.authorization, actor_var.get()))
        if request.authorization == "forged":
            raise Unauthenticated("The webhook is not signed by LiveKit")
        return call_pb2.HandleProviderEventResponse()


@pytest.fixture
def call():
    return Call()


@pytest.fixture
async def client(pki, call):
    async with serve("call-svc", [lambda s: call_pb2_grpc.add_CallServiceServicer_to_server(call, s)], pki) as port:
        # Identity is down: nobody signs in here.
        backends = Backends(lambda s: secure_channel(s, client_tls("api-gateway", pki), host="127.0.0.1",
                                                     port=port if s == "call-svc" else 1))
        app = create_app(GatewaySettings(), backends)
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app), base_url="https://test") as found:
            yield found
        await backends.close()


async def test_body_and_signature_arrive_unchanged(client, call):
    body = b'{ "event":"participant_joined",\n\t"id" : "EV_1", "name": "\xc3\xa9\\u00e9" }  '
    headers = {"Authorization": "signature", "Content-Type": "application/webhook+json"}
    reply = await client.post(PATH, content=body, headers=headers)
    assert (reply.status_code, reply.content) == (204, b"")
    assert call.seen == [(body, "signature", None)]


async def test_a_refused_signature_is_401(client):
    reply = await client.post(PATH, content=b"{}", headers={"Authorization": "forged"})
    assert reply.status_code == 401 and reply.json()["error"]["reason"] == "UNAUTHENTICATED"


async def test_unsigned_and_oversized_webhooks_do_not_reach_call(client, call):
    assert (await client.post(PATH, content=b"{}")).status_code == 401
    assert (await client.post(PATH, content=b"{}", headers={"Authorization": "x" * 5000})).status_code == 401
    large = await client.post(PATH, content=b"x" * (256 * 1024 + 1), headers={"Authorization": "signature"})
    assert large.status_code == 413
    assert (await client.get(PATH)).status_code == 405
    assert not call.seen
