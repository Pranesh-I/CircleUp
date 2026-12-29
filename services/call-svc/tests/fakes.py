"""Group, Notification and LiveKit under a test's control. Group's answers come from Group's own policy."""
from __future__ import annotations

import asyncio
import base64
import datetime as dt
import hashlib
import json
import uuid
from collections import defaultdict
from dataclasses import dataclass, field

import jwt

from call_svc.livekit_rooms import Signer
from call_svc.rooms import RoomsError
from circleup.group.v1 import group_pb2 as g
from circleup.group.v1 import group_pb2_grpc
from circleup.notification.v1 import notification_pb2, notification_pb2_grpc
from circleup_grpc import Unavailable
from group_svc.policy import Relation, account_denial, denial

KEY, SECRET = "test-key", "test-secret-of-at-least-32-characters"


@dataclass
class Circle:
    members: list[str]
    status: int = g.GROUP_STATUS_ACTIVE
    calls_enabled: bool = True
    seats: int = 8
    seconds: int = 3600
    revision: int = 1
    inactive: set[str] = field(default_factory=set)
    wrong_age: set[str] = field(default_factory=set)
    #: Those who ever belonged to it. Group tells them the limits, a stranger nothing.
    known: set[str] = field(default_factory=set)

    def __post_init__(self) -> None:
        self.known |= set(self.members)

    @property
    def rules(self) -> g.RuleSet:
        return g.RuleSet(calls_enabled=self.calls_enabled, maximum_call_participants=self.seats,
                         maximum_call_duration_seconds=self.seconds)


class FakeGroup(group_pb2_grpc.GroupServiceServicer):
    """The first member owns the group."""

    def __init__(self) -> None:
        self.groups: dict[str, Circle] = {}
        self.down = False
        self.delay = 0.0
        self.batches: list[int] = []

    def decide(self, request: g.AuthorizeRequest) -> str:
        circle = self.groups.get(request.group_id, Circle([]))
        return denial(request.action, self.relation(circle, request.account_id), circle.status, len(circle.members),
                      circle.rules) or account_denial(
            request.action, active=request.account_id not in circle.inactive,
            age_eligible=request.account_id not in circle.wrong_age)

    @staticmethod
    def relation(circle: Circle, account_id: str) -> Relation:
        if account_id not in circle.members:
            return Relation.FORMER if account_id in circle.known else Relation.NONE
        return Relation.OWNER if account_id == circle.members[0] else Relation.MEMBER

    async def _answer(self) -> None:
        await asyncio.sleep(self.delay)
        if self.down:
            raise Unavailable("down")

    async def GetGroupName(self, request, context):
        await self._answer()
        return g.GetGroupNameResponse(name="Weekend trip" if request.group_id in self.groups else "")

    async def Authorize(self, request, context):
        reason, circle = self.decide(request), self.groups.get(request.group_id)
        reply = g.AuthorizeResponse(allowed=not reason, denial_reason=reason)
        if circle and (relation := self.relation(circle, request.account_id)) is not Relation.NONE:
            reply.role, reply.group_status, reply.rules_revision = relation.role, circle.status, circle.revision
            reply.rules.CopyFrom(circle.rules)
            if not reason:
                reply.member_account_ids.extend(circle.members)
        await self._answer()  # the state when the question arrived, however late the answer is
        return reply

    async def AuthorizeSessions(self, request, context):
        self.batches.append(len(request.sessions))
        reasons = [self.decide(s) for s in request.sessions]
        await self._answer()
        return g.AuthorizeSessionsResponse(decisions=[g.SessionDecision(allowed=not r, denial_reason=r) for r in reasons])


class FakeNotification(notification_pb2_grpc.NotificationServiceServicer):
    """Follows the proto: stores one request per deduplication ID and ignores repeats."""

    def __init__(self) -> None:
        self.accepted: dict[str, notification_pb2.SendNotificationRequest] = {}
        self.asked = 0
        self.down = False

    async def SendNotification(self, request, context):
        self.asked += 1
        if self.down:
            raise Unavailable("down")
        self.accepted.setdefault(request.deduplication_id, request)
        return notification_pb2.SendNotificationResponse(accepted_count=len(request.account_ids))

    def about(self, call_id: str) -> list[tuple[str, set[str]]]:
        return [(notification_pb2.NotificationKind.Name(r.kind).removeprefix("NOTIFICATION_KIND_"), set(r.account_ids))
                for r in self.accepted.values() if r.data["call_id"] == call_id]


class Refused(Exception):
    """LiveKit did not let this connection in."""


class FakeLiveKit(Signer):
    """A server with auto_create off and token revocation on, as infra/livekit configures it."""

    server_url = "wss://livekit.test"

    def __init__(self) -> None:
        super().__init__(KEY, SECRET)
        self.open: dict[str, set[str]] = {}
        self.revoked: set[tuple[str, str]] = set()
        self.revokes = True
        self.down = False
        #: Removals fail, but closing a room works.
        self.removals_fail = False
        self.asked: dict[str, int] = defaultdict(int)
        self.most = 0

    async def _ask(self, what: str) -> None:
        self.asked[what] += 1
        await asyncio.sleep(0)
        if self.down:
            raise RoomsError("down")

    async def create(self, room):
        await self._ask("create")
        self.open.setdefault(room, set())

    async def remove(self, room, identity):
        await self._ask("remove")
        if self.removals_fail:
            raise RoomsError("timeout")
        self.open.get(room, set()).discard(identity)
        if self.revokes:
            self.revoked.add((room, identity))

    async def close(self, room):
        await self._ask("close")
        self.open.pop(room, None)

    async def rooms(self):
        await self._ask("rooms")
        return list(self.open)

    async def participants(self, room):
        await self._ask("participants")
        return set(self.open.get(room, ()))

    # What an app does

    def connect(self, token: str) -> tuple[str, str]:
        """Join with a token, as LiveKit checks it."""
        try:
            claims = jwt.decode(token, SECRET, algorithms=["HS256"], issuer=KEY)
        except jwt.InvalidTokenError as error:
            raise Refused(type(error).__name__) from None
        room, identity = claims["video"]["room"], claims["sub"]
        if (room, identity) in self.revoked or room not in self.open:
            raise Refused("revoked or no such room")
        if len(self.open[room] | {identity}) > 8:
            raise Refused("full")
        self.open[room].add(identity)
        self.most = max(self.most, len(self.open[room]))
        return room, identity

    def people(self, call_id: str) -> set[str]:
        """Accounts that are in the room."""
        return {name.rpartition("_")[0] for name in self.open.get(f"call-{call_id}", ())}


def signed(content: dict, *, key: str = KEY, secret: str = SECRET, valid_for: float = 300) -> tuple[bytes, str]:
    """Body and Authorization header, as LiveKit sends them."""
    body, now = json.dumps(content).encode(), dt.datetime.now(dt.UTC)
    claims = {"iss": key, "nbf": now + dt.timedelta(seconds=min(0, valid_for * 2)), "exp": now + dt.timedelta(seconds=valid_for),
              "sha256": base64.b64encode(hashlib.sha256(body).digest()).decode()}
    return body, jwt.encode(claims, secret, algorithm="HS256")


def signed_webhook(call_id: str, event: str = "participant_joined", **options) -> tuple[bytes, str]:
    return signed({"event": event, "id": f"EV_{uuid.uuid4().hex}", "createdAt": "1766570000",
                   "room": {"name": f"call-{call_id}"}, "aFieldOfTheFuture": {"x": 1}}, **options)
