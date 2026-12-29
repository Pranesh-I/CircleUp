"""What Call needs from LiveKit. ``livekit_rooms`` implements it; tests use a fake.

A room belongs to one call and a participant identity to one seat. An identity is never used again, so taking it
away can never hit somebody who came back properly.
"""
from __future__ import annotations

import datetime as dt
import uuid
from dataclasses import dataclass, field
from typing import Protocol

from circleup_grpc import Unavailable

#: Other rooms on the same server are not ours and are left alone.
PREFIX = "call-"
#: A token only opens the connection. Afterwards the lease decides.
TOKEN_LIFETIME = dt.timedelta(seconds=30)


class RoomsError(Exception):
    """LiveKit did not confirm what it was asked."""


class BadWebhook(Exception):
    """Not a webhook that our LiveKit signed."""


@dataclass(frozen=True)
class Token:
    value: str = field(repr=False)
    expire_time: dt.datetime


@dataclass(frozen=True)
class Notice:
    """A verified webhook."""

    event_id: str
    room: str


class Rooms(Protocol):
    server_url: str

    async def create(self, room: str) -> None:
        """Open the room, or keep it open."""

    async def remove(self, room: str, identity: str) -> None:
        """Disconnect the identity and refuse its tokens. Returns only if LiveKit confirmed it."""

    async def close(self, room: str) -> None:
        """Disconnect everybody and delete the room. Returns only if LiveKit confirmed it."""

    async def rooms(self) -> list[str]: ...

    async def participants(self, room: str) -> set[str]: ...

    def token(self, room: str, identity: str, *, video: bool) -> Token: ...

    def webhook(self, body: bytes, authorization: str) -> Notice:
        """Verify a webhook, or raise BadWebhook."""


class NoRooms:
    """Call without a configured LiveKit: nobody can be admitted, everything else works."""

    server_url = ""

    async def create(self, room: str) -> None:
        raise RoomsError("LiveKit is not configured")

    async def remove(self, room: str, identity: str) -> None:
        """Nobody was ever admitted."""

    async def close(self, room: str) -> None:
        """Nothing was ever opened."""

    async def rooms(self) -> list[str]:
        return []

    async def participants(self, room: str) -> set[str]:
        return set()

    def token(self, room: str, identity: str, *, video: bool) -> Token:
        raise Unavailable("Calls are not available")

    def webhook(self, body: bytes, authorization: str) -> Notice:
        raise BadWebhook("LiveKit is not configured")


def room_name(call_id: uuid.UUID) -> str:
    return f"{PREFIX}{call_id}"


def call_of(room: str) -> uuid.UUID | None:
    if not room.startswith(PREFIX):
        return None
    try:
        return uuid.UUID(room.removeprefix(PREFIX))
    except ValueError:
        return None


def identity(account_id: str, seat_id: uuid.UUID) -> str:
    """Clients find the person before the last underscore."""
    return f"{account_id}_{seat_id}"


def seat_of(name: str) -> uuid.UUID | None:
    try:
        return uuid.UUID(name.rpartition("_")[2])
    except ValueError:
        return None
