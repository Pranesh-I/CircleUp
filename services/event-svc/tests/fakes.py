"""Fakes of the services that Event asks, served over real mTLS. They follow the contracts in proto/.

Notification comes with Track A and Call's StartEventCall with Track C of Wave 3.
"""
from __future__ import annotations

import asyncio
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field

from circleup.call.v1 import call_pb2 as c
from circleup.call.v1 import call_pb2_grpc
from circleup.common.v1 import actions_pb2 as a
from circleup.group.v1 import group_pb2 as g
from circleup.group.v1 import group_pb2_grpc
from circleup.notification.v1 import notification_pb2 as n
from circleup.notification.v1 import notification_pb2_grpc
from circleup_grpc import InvalidArgument, Unavailable
from circleup_grpc.context import actor_var, idempotency_key_var


@dataclass
class FakeGroup:
    owner: str
    members: list[str]
    status: int = g.GROUP_STATUS_ACTIVE
    #: Actions that a rule has switched off.
    disabled: set[int] = field(default_factory=set)


class FakeGroupService(group_pb2_grpc.GroupServiceServicer):
    """The approved table for events and for starting a call (docs/contract-coverage.md)."""

    def __init__(self) -> None:
        self.groups: dict[str, FakeGroup] = {}
        self.down = False
        #: Runs once, after the next answer was decided: something that changes at that moment.
        self.meanwhile: Callable[[], Awaitable[None]] | None = None

    async def Authorize(self, request, context):
        if self.down:
            raise Unavailable("down")
        group = self.groups.get(request.group_id)
        if group is None or request.account_id not in group.members:
            return g.AuthorizeResponse(denial_reason="NOT_A_MEMBER")
        assert request.action in (a.ACTION_EVENT_CREATE, a.ACTION_EVENT_VIEW, a.ACTION_EVENT_UPDATE, a.ACTION_EVENT_RSVP,
                                  a.ACTION_CALL_START)
        reason = ""
        if group.status in (g.GROUP_STATUS_SUSPENDED, g.GROUP_STATUS_CLOSED):
            reason = "GROUP_NOT_ACTIVE"
        elif request.action in group.disabled:
            reason = "FEATURE_DISABLED"
        elif group.status != g.GROUP_STATUS_ACTIVE and request.action not in (a.ACTION_EVENT_VIEW, a.ACTION_EVENT_UPDATE):
            reason = "GROUP_NOT_ACTIVE"
        reply = g.AuthorizeResponse(
            allowed=not reason, denial_reason=reason, group_status=group.status,
            role=g.MEMBER_ROLE_OWNER if request.account_id == group.owner else g.MEMBER_ROLE_MEMBER,
            member_account_ids=[] if reason else group.members)
        if self.meanwhile:
            action, self.meanwhile = self.meanwhile, None
            await action()
        return reply


class FakeNotification(notification_pb2_grpc.NotificationServiceServicer):
    """Stores one notification per account and deduplication ID, and ignores repeats."""

    def __init__(self) -> None:
        self.down = False
        #: Accept the request, but lose the answer.
        self.mute = False
        #: Every request that arrived, also a refused one.
        self.asked: list[n.SendNotificationRequest] = []
        self.accepted: dict[str, n.SendNotificationRequest] = {}
        #: While set, a request waits for it before it is answered.
        self.gate: asyncio.Event | None = None

    async def SendNotification(self, request, context):
        assert actor_var.get() is None, "a stored request acts for nobody"
        assert idempotency_key_var.get() == request.deduplication_id
        assert request.account_ids and request.group_id and request.HasField("expire_time")
        self.asked.append(request)
        if self.gate:
            await self.gate.wait()
        if self.down:
            raise Unavailable("down")
        self.accepted.setdefault(request.deduplication_id, request)
        if self.mute:
            raise Unavailable("the answer got lost")
        return n.SendNotificationResponse(accepted_count=len(request.account_ids))

    def about(self, event_id: str, kind: int) -> list[n.SendNotificationRequest]:
        return [r for r in self.accepted.values() if r.data["event_id"] == event_id and r.kind == kind]


class FakeCall(call_pb2_grpc.CallServiceServicer):
    """One call per trigger ID."""

    def __init__(self) -> None:
        self.down = False
        self.mute = False
        self.asked: list[c.StartEventCallRequest] = []
        self.calls: dict[str, tuple[str, c.StartEventCallRequest]] = {}

    async def StartEventCall(self, request, context):
        assert actor_var.get() is None, "a stored request acts for nobody"
        if not request.trigger_id or not request.account_id or not request.kind:
            raise InvalidArgument("incomplete")
        self.asked.append(request)
        if self.down:
            raise Unavailable("down")
        call_id, _ = self.calls.setdefault(request.trigger_id, (str(uuid.uuid4()), request))
        if self.mute:
            raise Unavailable("the answer got lost")
        return c.StartEventCallResponse(call=c.Call(call_id=call_id, group_id=request.group_id, event_id=request.event_id))

    def about(self, event_id: str) -> list[c.StartEventCallRequest]:
        return [r for _, r in self.calls.values() if r.event_id == event_id]
