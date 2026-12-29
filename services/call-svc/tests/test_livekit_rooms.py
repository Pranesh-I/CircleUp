"""The adapter to LiveKit's SDK, against a small server that speaks LiveKit's API, and Call's settings."""
from __future__ import annotations

import asyncio
import time

import jwt
import pytest
from aiohttp import web
from fakes import KEY, SECRET
from livekit import api

from call_svc.config import LiveKitSettings, ring_time
from call_svc.livekit_rooms import connect
from call_svc.rooms import RoomsError
from circleup_grpc import ConfigurationError


class Server:
    """Answers with ``reply`` and remembers what was asked: method, request and the caller's grants."""

    def __init__(self) -> None:
        self.asked: list = []
        self.status, self.reply, self.delay = 200, b"", 0.0

    async def handle(self, request: web.Request) -> web.Response:
        claims = jwt.decode(request.headers["authorization"].removeprefix("Bearer "), SECRET, algorithms=["HS256"], issuer=KEY)
        self.asked.append((request.match_info["method"], await request.read(), claims["video"]))
        await asyncio.sleep(self.delay)
        if self.status != 200:
            return web.json_response({"code": "not_found" if self.status == 404 else "internal", "msg": "x"},
                                     status=self.status)
        return web.Response(body=self.reply, content_type="application/protobuf")


@pytest.fixture
async def server():
    found = Server()
    app = web.Application()
    app.router.add_post("/twirp/livekit.RoomService/{method}", found.handle)
    runner = web.AppRunner(app)
    await runner.setup()
    site = web.TCPSite(runner, "127.0.0.1", 0)
    await site.start()
    found.port = runner.addresses[0][1]
    yield found
    await runner.cleanup()


@pytest.fixture
async def rooms(server):
    async with connect(LiveKitSettings(f"http://127.0.0.1:{server.port}", "wss://public.test", KEY, SECRET)) as found:
        yield found


async def test_requests_are_as_livekit_expects_them(server, rooms):
    await rooms.create("call-1")
    await rooms.remove("call-1", "a_1")
    await rooms.close("call-1")
    created, removed, closed = server.asked
    request = api.CreateRoomRequest.FromString(created[1])
    assert (created[0], request.name, request.max_participants) == ("CreateRoom", "call-1", 8)
    request = api.RoomParticipantIdentity.FromString(removed[1])
    assert (removed[0], request.room, request.identity) == ("RemoveParticipant", "call-1", "a_1")
    assert 25 <= request.revoke_token_ts - time.time() <= 31, "tokens from before the removal are refused"
    assert (closed[0], api.DeleteRoomRequest.FromString(closed[1]).room) == ("DeleteRoom", "call-1")
    assert removed[2]["roomAdmin"] and removed[2]["room"] == "call-1"


async def test_answers_are_read(server, rooms):
    server.reply = api.ListRoomsResponse(rooms=[api.Room(name="call-1"), api.Room(name="x")]).SerializeToString()
    assert await rooms.rooms() == ["call-1", "x"]
    server.reply = api.ListParticipantsResponse(participants=[api.ParticipantInfo(identity="a_1")]).SerializeToString()
    assert await rooms.participants("call-1") == {"a_1"}


async def test_somebody_who_is_not_there_counts_as_removed(server, rooms):
    server.status = 404
    await rooms.remove("call-1", "a_1")
    await rooms.close("call-1")
    assert await rooms.participants("call-1") == set()


@pytest.mark.parametrize("fault", ["error", "slow", "stopped"])
async def test_no_answer_is_no_confirmation(server, rooms, fault):
    if fault == "error":
        server.status = 500
    elif fault == "slow":
        server.delay = 2
    started = time.monotonic()
    if fault == "stopped":
        async with connect(LiveKitSettings("http://127.0.0.1:1", "wss://public.test", KEY, SECRET)) as nobody:
            with pytest.raises(RoomsError):
                await nobody.remove("call-1", "a_1")
    else:
        for work in (rooms.remove("call-1", "a_1"), rooms.close("call-1")):
            with pytest.raises(RoomsError):
                await work
    assert time.monotonic() - started < 1.4, "two tries and closing fit into the time for cutting access"


@pytest.fixture
def environment(tmp_path):
    (tmp_path / "secret").write_text(SECRET)
    return {"CIRCLEUP_LIVEKIT_URL": "https://livekit-edge:7443", "CIRCLEUP_LIVEKIT_PUBLIC_URL": "wss://localhost:7443",
            "CIRCLEUP_LIVEKIT_API_KEY": KEY, "CIRCLEUP_LIVEKIT_API_SECRET_FILE": str(tmp_path / "secret")}


def test_settings_are_complete_or_absent(environment):
    settings = LiveKitSettings.from_env(environment)
    assert settings.api_secret == SECRET and SECRET not in repr(settings)
    assert LiveKitSettings.from_env({}) is None
    for name in environment:
        with pytest.raises(ConfigurationError, match=name):
            LiveKitSettings.from_env(environment | {name: ""})


@pytest.mark.parametrize(("name", "value"), [
    ("CIRCLEUP_LIVEKIT_URL", "http://livekit:7880"), ("CIRCLEUP_LIVEKIT_PUBLIC_URL", "ws://livekit:7880"),
    ("CIRCLEUP_LIVEKIT_PUBLIC_URL", "ws://localhost.example.com"),
    ("CIRCLEUP_LIVEKIT_PUBLIC_URL", "ws://key@localhost:7442"), ("CIRCLEUP_LIVEKIT_URL", "ws://localhost:7442"),
    ("CIRCLEUP_LIVEKIT_URL", "https://user:x@livekit"), ("CIRCLEUP_LIVEKIT_API_SECRET_FILE", "/nowhere")])
def test_unencrypted_addresses_and_unreadable_files_are_refused(environment, name, value):
    with pytest.raises(ConfigurationError):
        LiveKitSettings.from_env(environment | {name: value})


@pytest.mark.parametrize("address", ["ws://localhost:7442", "ws://127.0.0.1:7442", "ws://[::1]:7442", "wss://livekit.example.com"])
def test_apps_may_connect_without_tls_on_their_own_computer_only(environment, address):
    assert LiveKitSettings.from_env(environment | {"CIRCLEUP_LIVEKIT_PUBLIC_URL": address}).public_url == address


def test_the_ring_time_has_limits():
    assert ring_time({}).total_seconds() == 45
    assert ring_time({"CIRCLEUP_CALL_RING_SECONDS": "30"}).total_seconds() == 30
    for wrong in ("9", "121", "x"):
        with pytest.raises(ConfigurationError):
            ring_time({"CIRCLEUP_CALL_RING_SECONDS": wrong})
