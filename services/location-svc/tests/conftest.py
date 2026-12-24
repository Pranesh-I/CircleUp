"""Shared fixtures: ``db_session``, ``db_engine``, ``database``, ``pki``, ``world``, ``running``, ``caller`` and ``fails``.

``world`` is the service over mTLS with real PostgreSQL and Redis, and a Group that a test controls. Its answers
come from Group's own policy. Coordinates are synthetic.
"""
from __future__ import annotations

import asyncio
import datetime as dt
import os
import uuid
from contextlib import asynccontextmanager, contextmanager
from dataclasses import dataclass, field

import grpc
import pytest
from sqlalchemy import select, update

from circleup.group.v1 import group_pb2 as g
from circleup.group.v1 import group_pb2_grpc
from circleup.location.v1 import location_pb2 as l
from circleup.location.v1 import location_pb2_grpc
from circleup_db import session_factory
from circleup_grpc import ServiceSettings, Unavailable, error_reason, secure_channel
from circleup_grpc.context import actor_var
from circleup_grpc.testing import client_tls, serve, signed_actor
from group_svc.policy import Relation, account_denial, denial
from location_svc.dependencies import Dependencies
from location_svc.models import LatestPosition, SharingSession
from location_svc.redis_client import RedisSettings
from location_svc.samples import STREAM
from location_svc.service import LocationService
from location_svc.values import timestamp
from location_svc.worker import Worker

pytest_plugins = ["circleup_db.testing", "circleup_grpc.testing"]


@dataclass
class Place:
    members: set[str]
    status: int = g.GROUP_STATUS_ACTIVE
    location_enabled: bool = True
    inactive: set[str] = field(default_factory=set)
    wrong_age: set[str] = field(default_factory=set)


class FakeGroup(group_pb2_grpc.GroupServiceServicer):
    def __init__(self) -> None:
        self.groups: dict[str, Place] = {}
        self.down = False
        self.delay = 0.0
        self.batches: list[int] = []

    def decide(self, request: g.AuthorizeRequest) -> str:
        place = self.groups.get(request.group_id, Place(set()))
        relation = Relation.MEMBER if request.account_id in place.members else Relation.NONE
        return denial(request.action, relation, place.status, len(place.members),
                      g.RuleSet(location_enabled=place.location_enabled)) or account_denial(
            request.action, active=request.account_id not in place.inactive,
            age_eligible=request.account_id not in place.wrong_age)

    async def _answer(self) -> None:
        await asyncio.sleep(self.delay)
        if self.down:
            raise Unavailable("down")

    async def Authorize(self, request, context):
        reason = self.decide(request)  # the state when the question arrived, however late the answer is
        await self._answer()
        return g.AuthorizeResponse(allowed=not reason, denial_reason=reason)

    async def AuthorizeSessions(self, request, context):
        self.batches.append(len(request.sessions))
        reasons = [self.decide(s) for s in request.sessions]
        await self._answer()
        return g.AuthorizeSessionsResponse(decisions=[g.SessionDecision(allowed=not r, denial_reason=r) for r in reasons])


def position(latitude: float = 10.5, longitude: float = 20.5, *, age: float = 0) -> l.Position:
    captured = dt.datetime.now(dt.UTC) - dt.timedelta(seconds=age)
    return l.Position(latitude=latitude, longitude=longitude, accuracy_meters=5, capture_time=timestamp(captured))


def redis_settings(user: str) -> RedisSettings:
    if "CIRCLEUP_TEST_REDIS_HOST" not in os.environ:
        pytest.skip("needs --with redis")
    return RedisSettings.from_env(redis_environment(user))


def redis_environment(user: str) -> dict[str, str]:
    files = os.environ["CIRCLEUP_TEST_BACKEND_FILES"]
    return {"CIRCLEUP_REDIS_HOST": os.environ["CIRCLEUP_TEST_REDIS_HOST"], "CIRCLEUP_REDIS_USER": user,
            "CIRCLEUP_REDIS_PASSWORD_FILE": f"{files}/{user.replace('-', '_')}_redis_password",
            "CIRCLEUP_REDIS_CA_FILE": f"{files}/ca.crt"}


class World:
    def __init__(self, dependencies: Dependencies, group: FakeGroup, worker: Worker, queue, port, connect, stub, pki) -> None:
        self.dependencies, self.group, self.worker, self.queue = dependencies, group, worker, queue
        self.port, self.connect, self.stub, self.pki = port, connect, stub, pki
        self.sessions = dependencies.sessions

    def group_of(self, size: int = 2) -> tuple[str, list[str]]:
        group_id, people = str(uuid.uuid4()), [str(uuid.uuid4()) for _ in range(size)]
        self.group.groups[group_id] = Place(set(people))
        return group_id, people

    @contextmanager
    def acting(self, account_id: str | None):
        token = actor_var.set(signed_actor(self.pki, account_id) if account_id else None)
        try:
            yield
        finally:
            actor_var.reset(token)

    async def call(self, account_id: str | None, method: str, request):
        """Call as the gateway, on behalf of ``account_id``."""
        with self.acting(account_id):
            return await getattr(self.stub, method)(request)

    def watch(self, account_id: str, group_id: str):
        with self.acting(account_id):
            return self.stub.WatchLiveLocations(l.WatchLiveLocationsRequest(group_id=group_id))

    async def share(self, account_id: str, group_id: str, duration=l.SHARING_DURATION_FIFTEEN_MINUTES, consent=True) -> str:
        return (await self.call(account_id, "StartSharing", l.StartSharingRequest(
            group_id=group_id, duration=duration, consent=consent))).session.session_id

    async def publish(self, account_id: str, group_id: str, session_id: str, sequence: int, where=None) -> int:
        return (await self.call(account_id, "PublishPosition", l.PublishPositionRequest(
            group_id=group_id, session_id=session_id, sequence=sequence, position=where or position()))).accepted_sequence

    async def stop(self, account_id: str, group_id: str, session_id: str) -> l.SharingSession:
        return (await self.call(account_id, "StopSharing", l.StopSharingRequest(
            group_id=group_id, session_id=session_id))).session

    async def live(self, account_id: str, group_id: str) -> list[l.LiveLocation]:
        return list((await self.call(account_id, "GetLiveLocations", l.GetLiveLocationsRequest(group_id=group_id))).locations)

    async def work(self) -> int:
        """Let the worker store everything that waits."""
        done = 0
        while batch := await self.worker.step(block_ms=20):
            done += batch
        return done

    async def session(self, session_id: str) -> SharingSession:
        async with self.sessions() as session:
            return await session.get_one(SharingSession, uuid.UUID(session_id))

    async def stored(self, session_id: str) -> LatestPosition | None:
        async with self.sessions() as session:
            return (await session.execute(select(LatestPosition).where(
                LatestPosition.session_id == uuid.UUID(session_id)))).scalar_one_or_none()

    async def change(self, session_id: str, **values) -> None:
        async with self.sessions.begin() as session:
            await session.execute(update(SharingSession).where(
                SharingSession.session_id == uuid.UUID(session_id)).values(**values))

    async def let_expire(self, session_id: str) -> None:
        """As if the session had started so long ago that its time is over."""
        now = dt.datetime.now(dt.UTC)
        await self.change(session_id, start_time=now - dt.timedelta(minutes=16), expire_time=now - dt.timedelta(seconds=1))

    async def hold_lease(self, *session_ids: str) -> None:
        """For tests that take longer than a lease and are not about leases."""
        for session_id in session_ids:
            await self.change(session_id, lease_until=dt.datetime.now(dt.UTC) + dt.timedelta(minutes=5))


@pytest.fixture
async def world(db_engine, pki):
    redis, queue, group = redis_settings("location-svc").client(), redis_settings("location-worker").client(), FakeGroup()
    sessions = session_factory(db_engine)

    def connect(service, port, workload, **options):
        return secure_channel(service, client_tls(workload, pki), host="127.0.0.1", port=port, retries=False, **options)

    def add_group(server):
        group_pb2_grpc.add_GroupServiceServicer_to_server(group, server)

    async with redis, queue, serve("group-svc", [add_group], pki) as group_port:
        await queue.delete(STREAM)
        worker = Worker(queue, sessions, claim_idle_ms=0)
        await worker.prepare()
        async with connect("group-svc", group_port, "location-svc") as to_group:
            dependencies = Dependencies.connect(
                sessions, redis, to_group, max_concurrent_rpcs=ServiceSettings.max_concurrent_rpcs)

            def add_location(server):
                location_pb2_grpc.add_LocationServiceServicer_to_server(LocationService(dependencies), server)

            async with serve("location-svc", [add_location], pki) as port:
                async with connect("location-svc", port, "api-gateway") as channel:
                    stub = location_pb2_grpc.LocationServiceStub(channel)
                    yield World(dependencies, group, worker, queue, port, connect, stub, pki)
        await queue.delete(STREAM)


@pytest.fixture
async def running(world):
    """The same world with the service's own tasks: leases, sweeps and live updates."""
    async with world.dependencies.upkeep.running():
        yield world


@pytest.fixture
def caller(world):
    """A stub for another workload: ``async with caller("group-svc") as stub``."""

    @asynccontextmanager
    async def connect(workload):
        async with world.connect("location-svc", world.port, workload) as channel:
            yield location_pb2_grpc.LocationServiceStub(channel)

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
