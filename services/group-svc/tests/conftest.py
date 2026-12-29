"""Shared fixtures: ``db_session``, ``db_engine``, ``database``, ``pki`` and ``world``.

``world`` is the real service on a real database, called over mTLS, with a fake Identity. Its data is
committed, so every test uses its own random accounts.
"""
from __future__ import annotations

import asyncio
import datetime as dt
import uuid
from contextlib import AsyncExitStack, asynccontextmanager, contextmanager
from dataclasses import dataclass, field

import grpc
import pytest
from fake_identity import FakeIdentity, Person
from fake_services import FakeCall, FakeLocation, FakeNotification
from sqlalchemy import delete, func, select, update

from circleup.call.v1 import call_pb2_grpc
from circleup.group.v1 import group_pb2 as g
from circleup.group.v1 import group_pb2_grpc
from circleup.identity.v1 import identity_pb2_grpc
from circleup.location.v1 import location_pb2_grpc
from circleup.notification.v1 import notification_pb2_grpc
from circleup_db import session_factory
from circleup_events import JobRunner
from circleup_grpc import error_reason, secure_channel
from circleup_grpc.context import actor_var
from circleup_grpc.testing import client_tls, serve, signed_actor
from group_svc.app import Dependencies
from group_svc.identity import IdentityClient
from group_svc.models import ActiveRules, RuleRevision, jobs
from group_svc.outbound import Outbound
from group_svc.rules import EffectiveRules, StoredRules
from group_svc.service import GroupService
from group_svc.store import Store
from group_svc.succession import Succession

pytest_plugins = ["circleup_db.testing", "circleup_grpc.testing"]


def approved_defaults() -> g.RuleSet:
    """docs/requirements/business-rules-v1.md. An absent maximum age means unbounded."""
    return g.RuleSet(
        registration_minimum_age=18, join_minimum_age=18, group_minimum_size=2, group_maximum_size=20,
        location_enabled=True, images_enabled=True, expenses_enabled=True, calls_enabled=True, events_enabled=True,
        accepted_image_types=[g.IMAGE_TYPE_JPEG, g.IMAGE_TYPE_PNG, g.IMAGE_TYPE_WEBP], maximum_image_bytes=10_000_000,
        group_storage_bytes=1_000_000_000, maximum_call_participants=8, maximum_call_duration_seconds=3600)


@dataclass
class FakeRules:
    """Rules that a test can change at any moment."""

    rules: g.RuleSet = field(default_factory=approved_defaults)
    revision: int = 7

    async def effective(self, session, region, organization_id):
        copy = g.RuleSet()
        copy.CopyFrom(self.rules)
        return EffectiveRules(copy, self.revision)

    async def effective_many(self, session, places):
        return {place: await self.effective(session, *place) for place in places}


class World:
    def __init__(self, sessions, identity, rules, port, connect, pki) -> None:
        self.sessions, self.identity, self.rules = sessions, identity, rules
        self.port, self.connect, self.pki = port, connect, pki
        self.stub = None
        self.notification, self.location, self.calls = FakeNotification(), FakeLocation(), FakeCall()
        self.outbound: Outbound | None = None
        self.succession: Succession | None = None

    async def work(self) -> None:
        """Run every stored request that waits, as after its delay, once."""
        async def run() -> None:  # a task of its own, because a job changes the context
            async with self.sessions.begin() as session:
                await session.execute(update(jobs.table).where(
                    jobs.table.c.finish_time.is_(None), jobs.table.c.due_time <= func.now()).values(
                    next_attempt_time=func.now()))
            runner = JobRunner(jobs, self.sessions, {**self.outbound.handlers(), **self.succession.job_handlers()})
            while await runner.run_next():
                pass

        await asyncio.create_task(run())

    async def job(self, name: str, key: str):
        async with self.sessions() as session:
            return (await session.execute(select(jobs.table).where(
                jobs.table.c.name == name, jobs.table.c.key == key))).one_or_none()

    def person(self, **values) -> str:
        account_id = str(uuid.uuid4())
        self.identity.people[account_id] = Person(**values)
        return account_id

    async def call(self, account_id: str | None, method: str, request):
        """Call as the gateway, on behalf of ``account_id``."""
        token = actor_var.set(signed_actor(self.pki, account_id) if account_id else None)
        try:
            return await getattr(self.stub, method)(request)
        finally:
            actor_var.reset(token)

    async def create(self, owner: str | None, **values) -> g.Group:
        return (await self.call(owner, "CreateGroup", g.CreateGroupRequest(**({"name": "Trip"} | values)))).group

    async def invite(self, owner: str, group_id: str) -> str:
        return (await self.call(owner, "CreateInvitation", g.CreateInvitationRequest(
            group_id=group_id, channel=g.INVITATION_CHANNEL_LINK))).token

    async def accept(self, account_id: str | None, token: str) -> g.Group:
        return (await self.call(account_id, "AcceptInvitation", g.AcceptInvitationRequest(token=token))).group

    async def group_of(self, size: int, **values) -> tuple[str, list[str]]:
        """A group with ``size`` members, the owner first."""
        people = [self.person() for _ in range(size)]
        group = await self.create(people[0], **values)
        for account_id in people[1:]:
            await self.accept(account_id, await self.invite(people[0], group.group_id))
        return group.group_id, people

    async def get(self, account_id: str, group_id: str) -> g.Group:
        return (await self.call(account_id, "GetGroup", g.GetGroupRequest(group_id=group_id))).group

    async def remove(self, actor: str, group_id: str, target: str) -> None:
        await self.call(actor, "RemoveMember", g.RemoveMemberRequest(group_id=group_id, account_id=target))


@pytest.fixture
async def world(db_engine, pki):
    async with running(db_engine, pki, FakeRules()) as created:
        yield created


@pytest.fixture
async def governed(db_engine, pki):
    """``world`` with the published rules. Afterwards only the approved defaults apply again."""
    async with running(db_engine, pki, StoredRules()) as created:
        yield created
        async with created.sessions.begin() as session:
            await session.execute(delete(ActiveRules).where(ActiveRules.scope != "GLOBAL"))
            await session.execute(update(ActiveRules).values(
                revision_id=select(RuleRevision.revision_id).where(RuleRevision.revision == 1).scalar_subquery()))


@asynccontextmanager
async def running(db_engine, pki, rules):
    identity = FakeIdentity()

    def connect(service, port, workload):
        return secure_channel(service, client_tls(workload, pki), host="127.0.0.1", port=port, retries=False)

    def add_identity(server):
        identity_pb2_grpc.add_IdentityServiceServicer_to_server(identity, server)

    async with serve("identity-svc", [add_identity], pki) as identity_port:
        async with connect("identity-svc", identity_port, "group-svc") as to_identity:
            service = GroupService(Dependencies(
                session_factory(db_engine), IdentityClient(to_identity), rules, dt.timedelta(days=7)))

            def add_group(server):
                group_pb2_grpc.add_GroupServiceServicer_to_server(service, server)

            async with serve("group-svc", [add_group], pki) as port:
                async with connect("group-svc", port, "api-gateway") as channel:
                    created = World(session_factory(db_engine), identity, rules, port, connect, pki)
                    created.stub = group_pb2_grpc.GroupServiceStub(channel)
                    created.succession = Succession(Store(rules), IdentityClient(to_identity))
                    channels = []
                    async with AsyncExitStack() as stack:
                        for name, add, fake in (
                                ("notification-svc", notification_pb2_grpc.add_NotificationServiceServicer_to_server,
                                 created.notification),
                                ("location-svc", location_pb2_grpc.add_LocationServiceServicer_to_server, created.location),
                                ("call-svc", call_pb2_grpc.add_CallServiceServicer_to_server, created.calls)):
                            to = await stack.enter_async_context(serve(name, [lambda s, a=add, f=fake: a(f, s)], pki))
                            channels.append(await stack.enter_async_context(connect(name, to, "group-svc")))
                        created.outbound = Outbound(*channels, IdentityClient(to_identity))
                        yield created


@pytest.fixture
def caller(world):
    """A stub for another workload: ``async with caller("location-svc") as stub``."""

    @asynccontextmanager
    async def connect(workload):
        async with world.connect("group-svc", world.port, workload) as channel:
            yield group_pb2_grpc.GroupServiceStub(channel)

    return connect


@pytest.fixture
def fails():
    """Expect an RPC error with a gRPC status and a CircleUp reason."""

    @contextmanager
    def expect(code: str, reason: str | None = None):
        with pytest.raises(grpc.aio.AioRpcError) as info:
            yield
        assert (info.value.code().name, error_reason(info.value)) == (code, reason or code)

    return expect
