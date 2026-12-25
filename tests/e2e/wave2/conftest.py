"""``trip``: the real Group, Location and Media servers over mTLS, each with its own database. Only Identity is a fake."""
from __future__ import annotations

import asyncio
import importlib.util
import os
import sys
import time
import uuid
from contextlib import contextmanager
from pathlib import Path

import grpc
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

from circleup.group.v1 import group_pb2 as g
from circleup.group.v1 import group_pb2_grpc
from circleup.identity.v1 import identity_pb2 as i
from circleup.identity.v1 import identity_pb2_grpc
from circleup.location.v1 import location_pb2_grpc
from circleup.media.v1 import media_pb2_grpc
from circleup_db import migrate, session_factory
from circleup_db.testing import admin_url, disposable_database
from circleup_grpc import NotFound, ServiceSettings, Unavailable, error_reason, secure_channel
from circleup_grpc.context import actor_var
from circleup_grpc.testing import client_tls, serve, signed_actor
from group_svc.app import Dependencies as GroupDependencies
from group_svc.identity import IdentityClient
from group_svc.rules import StoredRules
from group_svc.service import GroupService
from location_svc.dependencies import Dependencies as LocationDependencies
from location_svc.samples import STREAM
from location_svc.service import LocationService
from location_svc.worker import Worker
from media_svc.app import Dependencies as MediaDependencies
from media_svc.config import StorageSettings
from media_svc.group import GroupClient
from media_svc.images import ImageReader
from media_svc.service import MediaService
from media_svc.storage import ObjectStorage

pytest_plugins = ["circleup_db.testing", "circleup_grpc.testing"]
SERVICES = Path(__file__).resolve().parents[3] / "services"
#: From the commit in Group until nobody sees or shares a position (docs/requirements/business-rules-v1.md).
LIMIT = 5.0


def helpers(service: str):
    """The test helpers of one service, which are both called conftest."""
    folder = SERVICES / service / "tests"
    sys.path.append(str(folder))
    name = f"{service.replace('-', '_')}_helpers"
    spec = importlib.util.spec_from_file_location(name, folder / "conftest.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


location, media = helpers("location-svc"), helpers("media-svc")


class People(identity_pb2_grpc.IdentityServiceServicer):
    """A fake Identity: adults in India, some of them administrators."""

    def __init__(self) -> None:
        self.accounts: dict[str, dict[str, int]] = {}
        self.platform: set[str] = set()
        self.suspended: set[str] = set()
        self.down = False

    def new(self, organizations: dict[str, int] | None = None, *, platform: bool = False) -> str:
        account_id = str(uuid.uuid4())
        self.accounts[account_id] = organizations or {}
        if platform:
            self.platform.add(account_id)
        return account_id

    def _answer(self, account_id: str) -> i.CheckEligibilityResponse:
        status = i.ACCOUNT_STATUS_SUSPENDED if account_id in self.suspended else i.ACCOUNT_STATUS_ACTIVE
        return i.CheckEligibilityResponse(
            age_eligible=True, contact_verified=True, status=status, region="IN",
            platform_role=i.PLATFORM_ROLE_ADMIN if account_id in self.platform else i.PLATFORM_ROLE_NONE,
            organizations=[i.OrganizationMembership(organization_id=o, role=role, region="IN")
                           for o, role in self.accounts[account_id].items()])

    def _reachable(self) -> None:
        if self.down:
            raise Unavailable("down")

    async def CheckEligibility(self, request, context):
        self._reachable()
        if request.account_id not in self.accounts:
            raise NotFound("No such account")
        return self._answer(request.account_id)

    async def CheckEligibilityBatch(self, request, context):
        self._reachable()
        return i.CheckEligibilityBatchResponse(results=[
            self._answer(c.account_id) if c.account_id in self.accounts else i.CheckEligibilityResponse()
            for c in request.checks])

    async def GetProfilesForService(self, request, context):
        self._reachable()
        return i.GetProfilesForServiceResponse(profiles=[
            i.Profile(account_id=a, display_name=f"Name {a[:4]}") for a in request.account_ids if a in self.accounts])


class Trip:
    #: How other services reach these: a function that opens a channel, and the ports of Group and Identity.
    connect = None
    group_port = identity_port = 0

    def __init__(self, people, stub, sessions, location, media, pki) -> None:
        self.people, self._stub, self.group_sessions = people, stub, sessions
        self.location, self.media, self._pki = location, media, pki

    async def group(self, account_id: str, method: str, request):
        token = actor_var.set(signed_actor(self._pki, account_id))
        try:
            return await getattr(self._stub, method)(request)
        finally:
            actor_var.reset(token)

    async def new_group(self, members: int, organization_id: str = "") -> tuple[str, list[str]]:
        """An active group made through Group's own API, and its members with the owner first."""
        belongs = {organization_id: i.ORGANIZATION_ROLE_MEMBER} if organization_id else {}
        accounts = [self.people.new(belongs) for _ in range(members)]
        group_id = (await self.group(accounts[0], "CreateGroup", g.CreateGroupRequest(
            name="Trip", organization_id=organization_id))).group.group_id
        for account_id in accounts[1:]:
            invitation = await self.group(accounts[0], "CreateInvitation", g.CreateInvitationRequest(
                group_id=group_id, channel=g.INVITATION_CHANNEL_LINK))
            await self.group(account_id, "AcceptInvitation", g.AcceptInvitationRequest(token=invitation.token))
        return group_id, accounts

    async def remove(self, owner: str, group_id: str, account_id: str) -> None:
        await self.group(owner, "RemoveMember", g.RemoveMemberRequest(group_id=group_id, account_id=account_id))

    async def share_position(self, account_id: str, group_id: str) -> str:
        session_id = await self.location.share(account_id, group_id)
        await self.location.publish(account_id, group_id, session_id, 1)
        await self.location.work()
        return session_id

    async def watch(self, account_id: str, group_id: str, session_id: str):
        """A live view that has shown the session's position."""
        stream = self.location.watch(account_id, group_id)
        async with asyncio.timeout(LIMIT):
            while (await stream.read()).updated.session_id != session_id:
                pass
        return stream

    async def refused(self, stream) -> tuple[float, str, str | None]:
        """When and why a live view ends."""
        try:
            async with asyncio.timeout(LIMIT + 3):
                while await stream.read() is not grpc.aio.EOF:
                    pass
        except grpc.aio.AioRpcError as error:
            return time.monotonic(), error.code().name, error_reason(error)
        raise AssertionError("the stream ended without a reason")

    async def told_of_end(self, stream, session_id: str) -> float:
        """When another member's live view learns that the session is over."""
        async with asyncio.timeout(LIMIT + 3):
            while (await stream.read()).ended_session_id != session_id:
                pass
        return time.monotonic()

    async def sharing_ends(self, session_id: str) -> float:
        async with asyncio.timeout(LIMIT + 3):
            while (await self.location.session(session_id)).status == "ACTIVE":
                await asyncio.sleep(0.02)
        assert await self.location.stored(session_id) is None
        return time.monotonic()


@pytest.fixture(scope="session")
def databases():
    with (disposable_database("group_svc", admin_url()) as one, disposable_database("location_svc", admin_url()) as two,
          disposable_database("media_svc", admin_url()) as three):
        created = {d.package: d for d in (one, two, three)}
        for package, database in created.items():
            migrate.upgrade(package, database.migrator)
        yield created


storage_env = media.storage_env
fails = location.fails


@pytest.fixture
async def trip(databases, pki, storage_env):
    assert "CIRCLEUP_TEST_REDIS_HOST" in os.environ, "run node tests/e2e/wave2/run.mjs"
    engines = {package: create_async_engine(d.app.url, poolclass=NullPool) for package, d in databases.items()}
    sessions = {package: session_factory(engine) for package, engine in engines.items()}
    people = People()
    async with sessions["location_svc"].begin() as session:
        # What an earlier test left open would be renewed with ours.
        await session.execute(text("DELETE FROM sharing_session"))

    def connect(service, port, workload, **options):
        return secure_channel(service, client_tls(workload, pki), host="127.0.0.1", port=port, retries=False, **options)

    redis, queue = (location.redis_settings(user).client() for user in ("location-svc", "location-worker"))
    async with (redis, queue,
                serve("identity-svc", [lambda s: identity_pb2_grpc.add_IdentityServiceServicer_to_server(people, s)],
                      pki) as identity,
                connect("identity-svc", identity, "group-svc") as to_identity):
        await queue.delete(STREAM)
        worker = Worker(queue, sessions["location_svc"], claim_idle_ms=0)
        await worker.prepare()
        group = GroupService(GroupDependencies(sessions["group_svc"], IdentityClient(to_identity), StoredRules()))
        async with (serve("group-svc", [lambda s: group_pb2_grpc.add_GroupServiceServicer_to_server(group, s)], pki) as port,
                    connect("group-svc", port, "location-svc") as from_location,
                    connect("group-svc", port, "media-svc") as from_media,
                    connect("group-svc", port, "api-gateway") as from_gateway):
            places = LocationDependencies.connect(sessions["location_svc"], redis, from_location,
                                                  max_concurrent_rpcs=ServiceSettings.max_concurrent_rpcs)
            photos = MediaDependencies(sessions["media_svc"], GroupClient(from_media),
                                       ObjectStorage(StorageSettings.from_env(storage_env)), ImageReader())
            async with (serve("location-svc", [lambda s: location_pb2_grpc.add_LocationServiceServicer_to_server(
                            LocationService(places), s)], pki) as location_port,
                        serve("media-svc", [lambda s: media_pb2_grpc.add_MediaServiceServicer_to_server(
                            MediaService(photos), s)], pki) as media_port,
                        connect("location-svc", location_port, "api-gateway") as to_location,
                        connect("media-svc", media_port, "api-gateway") as to_media,
                        places.upkeep.running()):
                made = Trip(
                    people, group_pb2_grpc.GroupServiceStub(from_gateway), sessions["group_svc"],
                    location.World(places, None, worker, queue, location_port, connect,
                                   location_pb2_grpc.LocationServiceStub(to_location), pki),
                    media.World(sessions["media_svc"], None, photos, media_pb2_grpc.MediaServiceStub(to_media), pki,
                                storage_env["CIRCLEUP_S3_CA_FILE"]), pki)
                made.connect, made.group_port, made.identity_port = connect, port, identity
                yield made
        await queue.delete(STREAM)
    for engine in engines.values():
        await engine.dispose()


@pytest.fixture
def refuses(trip, fails):
    """Both services refuse new activity and views of ``account_id``, for the same reason."""

    async def check(account_id: str, group_id: str, code: str, reason: str | None = None, *, views: bool = True) -> None:
        @contextmanager
        def refused():
            with fails(code, reason):
                yield

        with refused():
            await trip.location.share(account_id, group_id)
        with refused():
            await trip.media.announce(account_id, group_id, b"photo")
        if views:
            with refused():
                await trip.location.live(account_id, group_id)
            with refused():
                await trip.media.album(account_id, group_id)

    return check
