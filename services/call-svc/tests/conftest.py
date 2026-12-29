"""Shared fixtures: ``db_session``, ``db_engine``, ``database``, ``pki``, ``world``, ``running``, ``caller`` and ``fails``.

``world`` is the service over mTLS with real PostgreSQL, and a Group, Notification and LiveKit that a test controls.
"""
from __future__ import annotations

import asyncio
import datetime as dt
import uuid
from contextlib import asynccontextmanager, contextmanager

import grpc
import pytest
from fakes import Circle, FakeGroup, FakeLiveKit, FakeNotification
from sqlalchemy import delete, select, update

from call_svc.models import Call, CallSeat, jobs
from call_svc.outbound import Outbound
from call_svc.permissions import Permissions
from call_svc.service import CallService, Dependencies
from call_svc.upkeep import Upkeep
from circleup.call.v1 import call_pb2 as c
from circleup.call.v1 import call_pb2_grpc
from circleup.group.v1 import group_pb2_grpc
from circleup.notification.v1 import notification_pb2_grpc
from circleup_db import create_engine, session_factory
from circleup_events import JobRunner
from circleup_grpc import error_reason, secure_channel
from circleup_grpc.context import actor_var
from circleup_grpc.testing import client_tls, serve, signed_actor

pytest_plugins = ["circleup_db.testing", "circleup_grpc.testing"]
RING = dt.timedelta(seconds=45)


class World:
    def __init__(self, dependencies: Dependencies, group: FakeGroup, notification: FakeNotification, livekit: FakeLiveKit,
                 runner: JobRunner, port: int, stub, pki, connect) -> None:
        self.dependencies, self.group, self.notification, self.livekit = dependencies, group, notification, livekit
        self.runner, self.port, self.stub, self.pki, self.connect = runner, port, stub, pki, connect
        self.sessions, self.upkeep = dependencies.sessions, dependencies.upkeep

    def group_of(self, size: int = 3, **rules) -> tuple[str, list[str]]:
        """A new group. Its first member is the owner."""
        group_id, people = str(uuid.uuid4()), [str(uuid.uuid4()) for _ in range(size)]
        self.group.groups[group_id] = Circle(list(people), **rules)
        return group_id, people

    async def ask(self, account_id: str | None, method: str, request):
        """Call as the gateway, on behalf of ``account_id``."""
        token = actor_var.set(signed_actor(self.pki, account_id) if account_id else None)
        try:
            return await getattr(self.stub, method)(request)
        finally:
            actor_var.reset(token)

    async def start(self, account_id: str, group_id: str, kind=c.CALL_KIND_VIDEO) -> c.Call:
        return (await self.ask(account_id, "StartCall", c.StartCallRequest(group_id=group_id, kind=kind))).call

    async def admit(self, account_id: str, call: c.Call) -> c.JoinCallResponse:
        return await self.ask(account_id, "JoinCall", c.JoinCallRequest(group_id=call.group_id, call_id=call.call_id))

    async def enter(self, account_id: str, call: c.Call) -> str:
        """Join and connect to LiveKit. Returns the token."""
        token = (await self.admit(account_id, call)).access_token
        self.livekit.connect(token)
        return token

    async def leave(self, account_id: str, call: c.Call) -> None:
        await self.ask(account_id, "LeaveCall", c.LeaveCallRequest(group_id=call.group_id, call_id=call.call_id))

    async def decline(self, account_id: str, call: c.Call) -> None:
        await self.ask(account_id, "DeclineCall", c.DeclineCallRequest(group_id=call.group_id, call_id=call.call_id))

    async def end(self, account_id: str, call: c.Call) -> c.Call:
        return (await self.ask(account_id, "EndCall", c.EndCallRequest(group_id=call.group_id, call_id=call.call_id))).call

    async def view(self, account_id: str, call: c.Call) -> c.Call:
        return (await self.ask(account_id, "GetCall", c.GetCallRequest(group_id=call.group_id, call_id=call.call_id))).call

    async def states(self, account_id: str, call: c.Call) -> dict[str, str]:
        return {p.account_id: c.ParticipantStatus.Name(p.status).removeprefix("PARTICIPANT_STATUS_")
                for p in (await self.view(account_id, call)).participants}

    async def row(self, call: c.Call) -> Call:
        async with self.sessions() as session:
            return await session.get_one(Call, uuid.UUID(call.call_id))

    async def seats(self, call: c.Call) -> list[CallSeat]:
        async with self.sessions() as session:
            return list((await session.execute(select(CallSeat).where(CallSeat.call_id == uuid.UUID(call.call_id))
                                               .order_by(CallSeat.reserve_time))).scalars())

    async def change(self, call: c.Call, **values) -> None:
        async with self.sessions.begin() as session:
            await session.execute(update(Call).where(Call.call_id == uuid.UUID(call.call_id)).values(**values))

    async def change_seat(self, call: c.Call, account_id: str, **values) -> None:
        async with self.sessions.begin() as session:
            await session.execute(update(CallSeat).where(
                CallSeat.call_id == uuid.UUID(call.call_id), CallSeat.account_id == account_id,
                CallSeat.end_time.is_(None)).values(**values))

    async def work(self) -> None:
        """Run every job that is due."""
        while await self.runner.run_next():
            pass

    async def sweep(self) -> None:
        """One round of ending and cutting, and what follows from it."""
        for _ in range(2):
            await self.upkeep.sweep()
            await self.upkeep.settle()

    async def until(self, condition, seconds: float = 8.0) -> None:
        async with asyncio.timeout(seconds):
            while True:
                found = condition()
                if await found if asyncio.iscoroutine(found) else found:
                    return
                await asyncio.sleep(0.02)

    async def jobs(self, call: c.Call) -> list:
        async with self.sessions() as session:
            return list((await session.execute(select(jobs.table).where(
                jobs.table.c.payload["call_id"].astext == call.call_id).order_by(jobs.table.c.create_time))).all())


@pytest.fixture
async def world(database, pki):
    engine = create_engine(database.app)  # the service's own: one pool of seven connections
    group, notification, livekit, sessions = FakeGroup(), FakeNotification(), FakeLiveKit(), session_factory(engine)
    async with sessions.begin() as session:  # the database is shared by the tests of a run
        await session.execute(delete(Call))
        await session.execute(delete(jobs.table))

    def connect(service, port, workload):
        return secure_channel(service, client_tls(workload, pki), host="127.0.0.1", port=port, retries=False)

    async with (
        serve("group-svc", [lambda s: group_pb2_grpc.add_GroupServiceServicer_to_server(group, s)], pki) as group_port,
        serve("notification-svc", [lambda s: notification_pb2_grpc.add_NotificationServiceServicer_to_server(
            notification, s)], pki) as notification_port,
        connect("group-svc", group_port, "call-svc") as to_group,
        connect("notification-svc", notification_port, "call-svc") as to_notification,
    ):
        permissions = Permissions(to_group)
        upkeep = Upkeep(sessions, livekit, permissions)
        dependencies = Dependencies(sessions, permissions, livekit, upkeep, RING)
        runner = JobRunner(jobs, sessions, Outbound(to_notification).handlers())
        register = [lambda s: call_pb2_grpc.add_CallServiceServicer_to_server(CallService(dependencies), s)]
        async with (serve("call-svc", register, pki) as port,
                    connect("call-svc", port, "api-gateway") as channel):
            yield World(dependencies, group, notification, livekit, runner, port, call_pb2_grpc.CallServiceStub(channel),
                        pki, connect)
            await upkeep.settle()
    await engine.dispose()


@pytest.fixture
async def running(world):
    """The same world with the service's own tasks: leases, sweeps and the comparison with LiveKit."""
    async with world.upkeep.running():
        yield world


@pytest.fixture
def caller(world):
    """A stub for another workload: ``async with caller("group-svc") as stub``."""

    @asynccontextmanager
    async def connect(workload):
        async with world.connect("call-svc", world.port, workload) as channel:
            yield call_pb2_grpc.CallServiceStub(channel)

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
