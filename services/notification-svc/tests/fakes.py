"""Fakes of the three providers, and of the Group and Identity contracts, which are served over real mTLS."""
from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field

from circleup.common.v1 import actions_pb2 as a
from circleup.group.v1 import group_pb2 as g
from circleup.group.v1 import group_pb2_grpc
from circleup.identity.v1 import identity_pb2 as i
from circleup.identity.v1 import identity_pb2_grpc
from circleup_grpc import Unavailable
from notification_svc.providers import Outgoing


@dataclass
class FakeProvider:
    """Accepts everything, unless a test tells it what goes wrong next."""

    sent: list[Outgoing] = field(default_factory=list)
    #: Raised by the next attempts, one each.
    failures: list[BaseException] = field(default_factory=list)
    #: Every attempt, also the failed ones.
    attempts: list[Outgoing] = field(default_factory=list)
    hangs: bool = False

    async def send(self, message: Outgoing) -> str:
        self.attempts.append(message)
        if self.hangs:
            await asyncio.sleep(60)
        if self.failures:
            raise self.failures.pop(0)
        self.sent.append(message)
        return f"ref-{len(self.sent)}"

    def to(self, address: str) -> list[Outgoing]:
        return [m for m in self.sent if m.address == address]


class FakeGroupService(group_pb2_grpc.GroupServiceServicer):
    def __init__(self) -> None:
        self.members: dict[str, set[str]] = {}
        self.down = False
        #: Runs once, before the next answer.
        self.meanwhile: Callable[[], Awaitable[None]] | None = None

    async def Authorize(self, request, context):
        if self.down:
            raise Unavailable("down")
        assert request.action == a.ACTION_GROUP_VIEW
        if self.meanwhile:
            action, self.meanwhile = self.meanwhile, None
            await action()
        allowed = request.account_id in self.members.get(request.group_id, ())
        return g.AuthorizeResponse(allowed=allowed, denial_reason="" if allowed else "NOT_A_MEMBER")


class FakeIdentityService(identity_pb2_grpc.IdentityServiceServicer):
    def __init__(self) -> None:
        #: Account to its verified contacts, oldest first. Identity itself leaves out unverified ones and inactive accounts.
        self.contacts: dict[str, list[tuple[int, str]]] = {}
        self.down = False

    async def GetDeliveryContacts(self, request, context):
        if self.down:
            raise Unavailable("down")
        return i.GetDeliveryContactsResponse(contacts=[
            i.DeliveryContact(account_id=account, kind=kind, address=address)
            for account in request.account_ids for kind, address in self.contacts.get(account, [])])
