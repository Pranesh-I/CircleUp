"""LiveKit through its official server SDK. The only module that imports the SDK, which only Call's image has."""
from __future__ import annotations

import asyncio
import datetime as dt
import ssl
import time
from collections.abc import AsyncIterator, Awaitable
from contextlib import asynccontextmanager
from typing import TypeVar

import aiohttp
from livekit import api

from .config import LiveKitSettings
from .models import MAX_SEATS
from .rooms import TOKEN_LIFETIME, BadWebhook, Notice, RoomsError, Token

#: Each removal gets two tries and the room's closing a third within the approved 1.5 seconds.
CUT_TIMEOUT = 0.5
TIMEOUT = 1.0
#: Requests at the same time. A request's timeout begins when it is sent, not while it waits for its turn.
PARALLEL = 50
#: LiveKit keeps an unused room this long, which is longer than a token lives.
EMPTY_SECONDS = 120
#: LiveKit refuses the identity's tokens issued up to this much later, so that one it renewed at the same moment is
#: covered too. It accepts at most 60 seconds, clock differences included.
REVOKE_AHEAD = 30
#: Webhooks are far smaller.
MAX_WEBHOOK = 256 * 1024

T = TypeVar("T")


class Signer:
    """Tokens and webhook signatures. No network."""

    def __init__(self, key: str, secret: str) -> None:
        self._key, self._secret = key, secret
        self._receiver = api.WebhookReceiver(api.TokenVerifier(key, secret))

    def token(self, room: str, identity: str, *, video: bool) -> Token:
        """For one identity in one room. No data messages, no screen sharing, no administration."""
        expires = dt.datetime.now(dt.UTC).replace(microsecond=0) + TOKEN_LIFETIME
        grants = api.VideoGrants(
            room_join=True, room=room, can_subscribe=True, can_publish=True, can_publish_data=False,
            can_publish_sources=["microphone", "camera"] if video else ["microphone"], can_update_own_metadata=False)
        value = (api.AccessToken(self._key, self._secret).with_identity(identity).with_grants(grants)
                 .with_ttl(TOKEN_LIFETIME).to_jwt())
        return Token(value, expires)

    def webhook(self, body: bytes, authorization: str) -> Notice:
        if len(body) > MAX_WEBHOOK:
            raise BadWebhook("too large")
        try:
            # The signature covers the bytes, and encoding this text again gives the same ones.
            event = self._receiver.receive(body.decode("utf-8"), authorization.removeprefix("Bearer "))
        except Exception as error:  # noqa: BLE001 - the SDK raises many types for one answer: not signed by us
            raise BadWebhook(type(error).__name__) from None
        if not event.id:
            raise BadWebhook("no event ID")
        return Notice(event.id, event.room.name)


class LiveKitRooms(Signer):
    def __init__(self, settings: LiveKitSettings, session: aiohttp.ClientSession) -> None:
        super().__init__(settings.api_key, settings.api_secret)
        self.server_url = settings.public_url
        self._turns = asyncio.Semaphore(PARALLEL)
        # No failover: it would ask the server for other regions, which only the cloud has.
        self._room = api.LiveKitAPI(settings.url, settings.api_key, settings.api_secret, session=session, failover=False).room

    async def _ask(self, call: Awaitable[T], seconds: float) -> T | None:
        """The answer, or None if LiveKit does not know the room or person."""
        try:
            async with self._turns, asyncio.timeout(seconds):
                return await call
        except api.ServerError as error:
            if error.code == api.ServerErrorCode.NOT_FOUND:
                return None
            raise RoomsError(error.code) from None
        except (TimeoutError, aiohttp.ClientError, OSError) as error:
            raise RoomsError(type(error).__name__) from None

    async def create(self, room: str) -> None:
        await self._ask(self._room.create_room(api.CreateRoomRequest(
            name=room, empty_timeout=EMPTY_SECONDS, max_participants=MAX_SEATS)), TIMEOUT)

    async def remove(self, room: str, identity: str) -> None:
        await self._ask(self._room.remove_participant(api.RoomParticipantIdentity(
            room=room, identity=identity, revoke_token_ts=int(time.time()) + REVOKE_AHEAD)), CUT_TIMEOUT)

    async def close(self, room: str) -> None:
        await self._ask(self._room.delete_room(api.DeleteRoomRequest(room=room)), CUT_TIMEOUT)

    async def rooms(self) -> list[str]:
        reply = await self._ask(self._room.list_rooms(api.ListRoomsRequest()), TIMEOUT)
        return [room.name for room in reply.rooms] if reply else []

    async def participants(self, room: str) -> set[str]:
        reply = await self._ask(self._room.list_participants(api.ListParticipantsRequest(room=room)), TIMEOUT)
        return {p.identity for p in reply.participants} if reply else set()


@asynccontextmanager
async def connect(settings: LiveKitSettings) -> AsyncIterator[LiveKitRooms]:
    """Connections are opened on first use."""
    tls = ssl.create_default_context(cafile=str(settings.ca_file)) if settings.ca_file else True
    async with aiohttp.ClientSession(connector=aiohttp.TCPConnector(ssl=tls)) as session:
        yield LiveKitRooms(settings, session)
