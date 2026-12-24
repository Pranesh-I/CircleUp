"""Shared fixtures: ``db_session``, ``db_engine``, ``database``, ``pki``, ``storage_env`` and ``world``.

``world`` is the real service on a real database and the real storage emulator, called over mTLS, with a fake
Group. Its data is committed, so every test uses its own random group and accounts.
"""
import datetime as dt
import hashlib
import os
import ssl
import urllib.error
import urllib.request
import uuid
from contextlib import contextmanager

import grpc
import pytest
from fake_group import FakeGroup, FakeGroupService, Report
from pictures import picture
from sqlalchemy import func, select, update

from circleup.common.v1 import events_pb2
from circleup.group.v1 import group_pb2_grpc
from circleup.media.v1 import media_pb2 as m
from circleup.media.v1 import media_pb2_grpc
from circleup_db import session_factory
from circleup_events import JobRunner
from circleup_grpc import error_reason, secure_channel
from circleup_grpc.context import actor_var
from circleup_grpc.testing import client_tls, serve, signed_actor
from media_svc import objects as names
from media_svc.app import Dependencies
from media_svc.config import StorageSettings
from media_svc.group import GroupClient
from media_svc.images import ImageReader
from media_svc.models import Album, Photo, Upload, jobs, messaging
from media_svc.service import MediaService
from media_svc.storage import ObjectStorage
from media_svc.work import Work

pytest_plugins = ["circleup_db.testing", "circleup_grpc.testing"]


@pytest.fixture
def storage_env() -> dict[str, str]:
    """The settings that Compose gives Media, for a private bucket with the real policy.

    Needs ``node scripts/test/run.mjs --with storage services/media-svc``; the test is skipped without it.
    """
    if "CIRCLEUP_TEST_STORAGE" not in os.environ:
        pytest.skip("needs --with storage")
    files, endpoint = os.environ["CIRCLEUP_TEST_BACKEND_FILES"], os.environ["CIRCLEUP_TEST_STORAGE"]
    return {
        "CIRCLEUP_S3_REGION": "ap-south-1", "CIRCLEUP_S3_BUCKET": "circleup-media",
        "CIRCLEUP_S3_ENDPOINT": endpoint, "CIRCLEUP_S3_PUBLIC_ENDPOINT": endpoint, "CIRCLEUP_S3_CA_FILE": f"{files}/ca.crt",
        "CIRCLEUP_S3_ACCESS_KEY": "media-svc", "CIRCLEUP_S3_SECRET_KEY_FILE": f"{files}/media_svc_storage_password",
    }


class World:
    def __init__(self, sessions, group, deps, stub, pki, ca_file) -> None:
        self.sessions, self.group, self.deps, self.stub, self.pki = sessions, group, deps, stub, pki
        self.storage: ObjectStorage = deps.storage
        self.work = Work(deps.storage, deps.images)
        self._ca = ca_file

    def new_group(self, members: int = 2) -> tuple[str, list[str]]:
        """A group, and its members with the owner first."""
        group_id, people = str(uuid.uuid4()), [str(uuid.uuid4()) for _ in range(members)]
        self.group.groups[group_id] = FakeGroup(people[0], people)
        return group_id, people

    def new_report(self, group_id: str, photo_id: str, organization_id: str = "") -> tuple[str, str]:
        """An open report, and the administrator who handles it."""
        report_id, administrator = str(uuid.uuid4()), str(uuid.uuid4())
        self.group.reports[report_id] = Report(administrator, group_id, photo_id, organization_id)
        return report_id, administrator

    async def call(self, account_id: str | None, method: str, request):
        """Call as the gateway, on behalf of ``account_id``."""
        token = actor_var.set(signed_actor(self.pki, account_id) if account_id else None)
        try:
            return await getattr(self.stub, method)(request, timeout=30)
        finally:
            actor_var.reset(token)

    async def announce(self, account_id: str, group_id: str, data: bytes, **values) -> m.CreateUploadResponse:
        request = {"group_id": group_id, "content_type": "image/jpeg", "byte_size": len(data),
                   "sha256": hashlib.sha256(data).hexdigest()} | values
        return await self.call(account_id, "CreateUpload", m.CreateUploadRequest(**request))

    def send(self, link: m.SignedRequest, data: bytes | None = None, headers: dict | None = None) -> tuple[int, bytes]:
        """What a browser does with a signed link: no account, only the link."""
        request = urllib.request.Request(link.url, method=link.method, data=data,
                                         headers=dict(link.headers) if headers is None else headers)
        try:
            with urllib.request.urlopen(request, timeout=10, context=ssl.create_default_context(cafile=self._ca)) as reply:
                return reply.status, reply.read()
        except urllib.error.HTTPError as error:
            return error.code, b""

    async def complete(self, account_id: str, group_id: str, upload_id: str) -> m.Photo:
        return (await self.call(account_id, "CompleteUpload", m.CompleteUploadRequest(
            group_id=group_id, upload_id=upload_id))).photo

    async def share(self, account_id: str, group_id: str, data: bytes | None = None, **values) -> m.Photo:
        """The whole way of a photo into the album."""
        data = data or picture()
        created = await self.announce(account_id, group_id, data, **values)
        assert self.send(created.upload, data)[0] == 200
        return await self.complete(account_id, group_id, created.upload_id)

    async def album(self, account_id: str, group_id: str) -> list[str]:
        reply = await self.call(account_id, "ListPhotos", m.ListPhotosRequest(group_id=group_id))
        return [p.photo_id for p in reply.photos]

    async def usage(self, account_id: str, group_id: str) -> tuple[int, int]:
        reply = await self.call(account_id, "GetStorageUsage", m.GetStorageUsageRequest(group_id=group_id))
        return reply.used_bytes, reply.reserved_bytes

    async def books_balance(self, group_id: str) -> tuple[int, int]:
        """The album's numbers, after checking that they equal the sum of its photos and pending uploads."""
        key = uuid.UUID(group_id)
        async with self.sessions() as session:
            album = await session.get(Album, key)
            used = await session.scalar(select(func.coalesce(func.sum(Photo.byte_size), 0)).where(Photo.group_id == key))
            reserved = await session.scalar(select(func.coalesce(func.sum(Upload.byte_size), 0)).where(
                Upload.group_id == key, Upload.state == "PENDING"))
        assert (album.used_bytes, album.reserved_bytes) == (used, reserved)
        return album.used_bytes, album.reserved_bytes

    async def stored(self, id_: str) -> set[str]:
        """Which objects exist for an upload or photo."""
        found = {"incoming": names.incoming, "photo": names.original, "thumbnail": names.thumbnail}
        return {kind for kind, name in found.items() if await self.storage.read(name(id_), 0) is not None}

    async def run_jobs(self) -> None:
        """Run everything that is due, as a freshly started service would."""
        runner = JobRunner(jobs, self.sessions, self.work.handlers())
        while await runner.run_next():
            pass

    async def later(self, upload_id: str, passed: dt.timedelta) -> None:
        """Let time pass for one upload and its jobs."""
        table = jobs.table
        async with self.sessions.begin() as session:
            await session.execute(update(Upload).where(Upload.upload_id == uuid.UUID(upload_id)).values(
                expire_time=Upload.expire_time - passed))
            await session.execute(update(table).where(table.c.payload["upload_id"].astext == upload_id).values(
                due_time=table.c.due_time - passed, next_attempt_time=table.c.next_attempt_time - passed))

    async def job(self, name: str, key: str):
        table = jobs.table
        async with self.sessions() as session:
            return (await session.execute(select(table).where(table.c.name == name, table.c.key == key))).first()

    async def audits(self, target_id: str) -> list[events_pb2.AuditRecorded]:
        async with self.sessions() as session:
            bodies = await session.scalars(select(messaging.outbox.c.body).where(
                messaging.outbox.c.routing_key == "audit.recorded").order_by(messaging.outbox.c.create_time))
        events = [events_pb2.DomainEvent.FromString(b).audit_recorded for b in bodies]
        return [e for e in events if e.target_id == target_id]


@pytest.fixture
async def world(db_engine, pki, storage_env):
    group, sessions = FakeGroupService(), session_factory(db_engine)

    def connect(service, port, workload):
        return secure_channel(service, client_tls(workload, pki), host="127.0.0.1", port=port, retries=False)

    async with (serve("group-svc", [lambda s: group_pb2_grpc.add_GroupServiceServicer_to_server(group, s)], pki) as group_port,
                connect("group-svc", group_port, "media-svc") as to_group):
        deps = Dependencies(sessions, GroupClient(to_group), ObjectStorage(StorageSettings.from_env(storage_env)), ImageReader())
        async with (serve("media-svc", [lambda s: media_pb2_grpc.add_MediaServiceServicer_to_server(MediaService(deps), s)],
                          pki) as port, connect("media-svc", port, "api-gateway") as channel):
            yield World(sessions, group, deps, media_pb2_grpc.MediaServiceStub(channel), pki, storage_env["CIRCLEUP_S3_CA_FILE"])


@pytest.fixture
def fails():
    """Expect an RPC error with a gRPC status and a CircleUp reason."""

    @contextmanager
    def expect(code: str, reason: str | None = None):
        with pytest.raises(grpc.aio.AioRpcError) as info:
            yield
        assert (info.value.code().name, error_reason(info.value)) == (code, reason or code)

    return expect
