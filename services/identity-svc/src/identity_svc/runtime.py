"""What the handlers need from outside: database, tokens and other services.

Everything that leaves this service sits behind a small protocol, so tests and
tracks that are not merged yet can put a fake in its place.
"""
from __future__ import annotations

import datetime as dt
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from typing import Protocol

import grpc
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from circleup.group.v1 import group_pb2, group_pb2_grpc
from circleup.notification.v1 import notification_pb2, notification_pb2_grpc
from circleup_grpc import PrincipalSigner, Unavailable

from .config import IdentitySettings

#: Shorter than our callers' 5 seconds, so that they still get an answer when Notification does not respond.
SEND_TIMEOUT_SECONDS = 3.0


@dataclass(frozen=True)
class SignIn:
    subject: str
    #: When the user entered their credentials. Refreshing a token does not change it.
    time: dt.datetime


class Tokens(Protocol):
    async def verify(self, token: str) -> SignIn: ...

    async def verified_contacts(self, token: str, subject: str) -> list[str]: ...


class Group(Protocol):
    async def registration_rules(self, region: str, organization_id: str | None) -> group_pb2.RuleSet: ...

    async def visible_profiles(self, account_id: str, targets: Sequence[str]) -> set[str]: ...


class Messages(Protocol):
    async def send(self, kind: notification_pb2.NotificationKind, contact: str, address: str, deduplication_id: str,
                   data: dict[str, str], expire_time: dt.datetime) -> None: ...


class GrpcGroup:
    def __init__(self, channel: grpc.aio.Channel) -> None:
        self._stub = group_pb2_grpc.GroupServiceStub(channel)

    async def registration_rules(self, region: str, organization_id: str | None) -> group_pb2.RuleSet:
        organizations = [organization_id] if organization_id else []
        request = group_pb2.GetRegistrationRulesRequest(region=region, organization_ids=organizations)
        try:
            return (await self._stub.GetRegistrationRules(request)).rules
        except grpc.aio.AioRpcError:
            raise Unavailable("The rules cannot be checked at the moment") from None

    async def visible_profiles(self, account_id: str, targets: Sequence[str]) -> set[str]:
        request = group_pb2.AuthorizeProfilesRequest(account_id=account_id, target_account_ids=targets)
        try:
            return set((await self._stub.AuthorizeProfiles(request)).visible_account_ids)
        except grpc.aio.AioRpcError:
            raise Unavailable("Group membership cannot be checked at the moment") from None


class GrpcMessages:
    def __init__(self, channel: grpc.aio.Channel) -> None:
        self._stub = notification_pb2_grpc.NotificationServiceStub(channel)

    async def send(self, kind: notification_pb2.NotificationKind, contact: str, address: str, deduplication_id: str,
                   data: dict[str, str], expire_time: dt.datetime) -> None:
        request = notification_pb2.SendDirectMessageRequest(deduplication_id=deduplication_id, kind=kind, data=data)
        setattr(request, "email" if contact == "EMAIL" else "phone", address)
        request.expire_time.FromDatetime(expire_time)
        try:
            await self._stub.SendDirectMessage(request, timeout=SEND_TIMEOUT_SECONDS)
        except grpc.aio.AioRpcError:
            raise Unavailable("The message cannot be sent at the moment") from None


def utc_now() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


@dataclass(frozen=True)
class Runtime:
    sessions: async_sessionmaker[AsyncSession]
    tokens: Tokens
    signer: PrincipalSigner
    group: Group
    messages: Messages
    settings: IdentitySettings = field(default_factory=IdentitySettings)
    now: Callable[[], dt.datetime] = utc_now
