"""Media and the real Group service together: two servers, two databases, mTLS, and only Identity is a fake.

The other tests use a fake of Group. This file proves that the real one agrees with it.
"""
from __future__ import annotations

import uuid

import pytest
from conftest import World
from pictures import picture
from sqlalchemy import select
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

from circleup.common.v1 import events_pb2
from circleup.group.v1 import group_pb2 as g
from circleup.group.v1 import group_pb2_grpc
from circleup.identity.v1 import identity_pb2 as i
from circleup.identity.v1 import identity_pb2_grpc
from circleup.media.v1 import media_pb2 as m
from circleup.media.v1 import media_pb2_grpc
from circleup_db import migrate, session_factory
from circleup_db.testing import admin_url, disposable_database
from circleup_grpc import NotFound, Unavailable, secure_channel
from circleup_grpc.context import actor_var
from circleup_grpc.testing import client_tls, serve, signed_actor
from group_svc import audit
from group_svc.app import Dependencies as GroupDependencies
from group_svc.identity import IdentityClient
from group_svc.models import AuditEntry
from group_svc.rules import StoredRules
from group_svc.service import GroupService
from media_svc.app import Dependencies
from media_svc.config import StorageSettings
from media_svc.group import GroupClient
from media_svc.images import ImageReader
from media_svc.models import messaging
from media_svc.service import MediaService
from media_svc.storage import ObjectStorage


@pytest.fixture(scope="session")
def group_database():
    with disposable_database("group_svc", admin_url()) as created:
        migrate.upgrade("group_svc", created.migrator)
        yield created


class People(identity_pb2_grpc.IdentityServiceServicer):
    """A fake Identity: active adults, some of them administrators."""

    def __init__(self) -> None:
        #: Account to the organizations it belongs to, with its role there.
        self.accounts: dict[str, dict[str, int]] = {}
        self.platform: set[str] = set()
        self.down = False

    def new(self, organizations: dict[str, int] | None = None, *, platform: bool = False) -> str:
        account_id = str(uuid.uuid4())
        self.accounts[account_id] = organizations or {}
        if platform:
            self.platform.add(account_id)
        return account_id

    async def CheckEligibility(self, request, context):
        if self.down:
            raise Unavailable("down")
        if request.account_id not in self.accounts:
            raise NotFound("No such account")
        return i.CheckEligibilityResponse(
            age_eligible=True, contact_verified=True, status=i.ACCOUNT_STATUS_ACTIVE, region="IN",
            platform_role=i.PLATFORM_ROLE_ADMIN if request.account_id in self.platform else i.PLATFORM_ROLE_NONE,
            organizations=[i.OrganizationMembership(organization_id=o, role=role, region="IN")
                           for o, role in self.accounts[request.account_id].items()])


class Both:
    def __init__(self, media: World, people: People, group_stub, group_sessions, pki) -> None:
        self.media, self.people, self._stub, self.group_sessions, self._pki = media, people, group_stub, group_sessions, pki

    async def group(self, account_id: str, method: str, request):
        token = actor_var.set(signed_actor(self._pki, account_id))
        try:
            return await getattr(self._stub, method)(request)
        finally:
            actor_var.reset(token)

    async def new_group(self, organization_id: str = "") -> tuple[str, str, str]:
        """An active group with its owner and one member."""
        belongs = {organization_id: i.ORGANIZATION_ROLE_MEMBER} if organization_id else {}
        owner, member = self.people.new(belongs), self.people.new(belongs)
        group_id = (await self.group(owner, "CreateGroup", g.CreateGroupRequest(
            name="Trip", organization_id=organization_id))).group.group_id
        invitation = await self.group(owner, "CreateInvitation", g.CreateInvitationRequest(
            group_id=group_id, channel=g.INVITATION_CHANNEL_LINK))
        await self.group(member, "AcceptInvitation", g.AcceptInvitationRequest(token=invitation.token))
        return group_id, owner, member

    async def report(self, account_id: str, group_id: str, photo_id: str) -> str:
        return (await self.group(account_id, "CreateReport", g.CreateReportRequest(
            subject=g.REPORT_SUBJECT_PHOTO, subject_id=photo_id, group_id=group_id,
            category=g.REPORT_CATEGORY_SPAM))).report.report_id

    async def audited(self, target_id: str) -> list[AuditEntry]:
        """Hand Media's audit events to Group's own handler, as the broker would, and read Group's log."""
        async with self.media.sessions() as session:
            bodies = await session.scalars(select(messaging.outbox.c.body).order_by(messaging.outbox.c.create_time))
        async with self.group_sessions.begin() as session:
            for event in map(events_pb2.DomainEvent.FromString, bodies):
                known = await session.get(AuditEntry, uuid.UUID(event.event_id))
                if event.audit_recorded.target_id == target_id and known is None:
                    await audit.receive(session, event)
        async with self.group_sessions() as session:
            return list(await session.scalars(select(AuditEntry).where(AuditEntry.target_id == target_id)
                                              .order_by(AuditEntry.create_time)))


@pytest.fixture
async def both(db_engine, group_database, pki, storage_env):
    people, sessions = People(), session_factory(db_engine)
    engine = create_async_engine(group_database.app.url, poolclass=NullPool)
    group_sessions = session_factory(engine)

    def connect(service, port, workload):
        return secure_channel(service, client_tls(workload, pki), host="127.0.0.1", port=port, retries=False)

    async with (serve("identity-svc", [lambda s: identity_pb2_grpc.add_IdentityServiceServicer_to_server(people, s)], pki) as one,
                connect("identity-svc", one, "group-svc") as to_identity):
        group = GroupService(GroupDependencies(group_sessions, IdentityClient(to_identity), StoredRules()))
        async with (serve("group-svc", [lambda s: group_pb2_grpc.add_GroupServiceServicer_to_server(group, s)], pki) as two,
                    connect("group-svc", two, "media-svc") as to_group, connect("group-svc", two, "api-gateway") as gateway):
            storage = ObjectStorage(StorageSettings.from_env(storage_env))
            deps = Dependencies(sessions, GroupClient(to_group), storage, ImageReader())
            async with (serve("media-svc", [lambda s: media_pb2_grpc.add_MediaServiceServicer_to_server(MediaService(deps), s)],
                              pki) as three, connect("media-svc", three, "api-gateway") as channel):
                media = World(sessions, None, deps, media_pb2_grpc.MediaServiceStub(channel), pki,
                              storage_env["CIRCLEUP_S3_CA_FILE"])
                yield Both(media, people, group_pb2_grpc.GroupServiceStub(gateway), group_sessions, pki)
    await engine.dispose()


def view(report_id):
    return m.ViewReportedPhotoRequest(report_id=report_id)


async def test_the_way_of_a_photo_with_the_real_permissions_and_rules(both, fails):
    group_id, owner, member = await both.new_group()
    data = picture()
    photo = await both.media.share(member, group_id, data)
    assert await both.media.album(owner, group_id) == [photo.photo_id]
    usage = await both.media.call(owner, "GetStorageUsage", m.GetStorageUsageRequest(group_id=group_id))
    assert (usage.used_bytes, usage.limit_bytes) == (len(data), 1_000_000_000)
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await both.media.album(both.people.new(), group_id)
    await both.group(owner, "RemoveMember", g.RemoveMemberRequest(group_id=group_id, account_id=member))
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await both.media.album(member, group_id)
    with fails("FAILED_PRECONDITION", "GROUP_NOT_ACTIVE"):  # one member left: restricted
        await both.media.announce(owner, group_id, data)
    await both.media.call(owner, "DeletePhoto", m.DeletePhotoRequest(group_id=group_id, photo_id=photo.photo_id))
    (entry,) = await both.audited(photo.photo_id)
    assert (entry.operation, entry.actor_account_id, entry.group_id, entry.producer) == (
        "PHOTO_DELETED_BY_OWNER", owner, group_id, "media-svc")


async def test_a_reported_photo_until_its_report_closes(both, fails):
    organization = str(uuid.uuid4())
    group_id, owner, member = await both.new_group(organization)
    administrator = both.people.new({organization: i.ORGANIZATION_ROLE_ADMIN})
    data = picture()
    photo = await both.media.share(member, group_id, data)
    report_id = await both.report(owner, group_id, photo.photo_id.upper())

    others = {"member": member, "platform": both.people.new(platform=True),
              "another organization": both.people.new({str(uuid.uuid4()): i.ORGANIZATION_ROLE_ADMIN})}
    for account_id in others.values():
        with fails("PERMISSION_DENIED"):
            await both.media.call(account_id, "ViewReportedPhoto", view(report_id))
    for unknown in ("x", str(uuid.uuid4())):
        with fails("PERMISSION_DENIED"):
            await both.media.call(administrator, "ViewReportedPhoto", view(unknown))

    reply = await both.media.call(administrator, "ViewReportedPhoto", view(report_id))
    assert both.media.send(reply.download) == (200, data)
    both.people.down = True
    with fails("UNAVAILABLE"):
        await both.media.call(administrator, "ViewReportedPhoto", view(report_id))
    both.people.down = False

    await both.group(administrator, "ResolveReport", g.ResolveReportRequest(
        report_id=report_id, status=g.REPORT_STATUS_RESOLVED, resolution="done"))
    with fails("FAILED_PRECONDITION", "REPORT_NOT_OPEN"):
        await both.media.call(administrator, "ViewReportedPhoto", view(report_id))
    with fails("FAILED_PRECONDITION", "REPORT_NOT_OPEN"):
        await both.media.call(administrator, "DeleteReportedPhoto", m.DeleteReportedPhotoRequest(report_id=report_id, reason="x"))
    (entry,) = await both.audited(photo.photo_id)
    assert (entry.operation, entry.actor_account_id, entry.report_id, entry.organization_ids) == (
        "REPORTED_PHOTO_VIEWED", administrator, report_id, [organization])


async def test_a_platform_administrator_deletes_a_reported_photo_of_an_independent_group(both):
    group_id, owner, member = await both.new_group()
    administrator = both.people.new(platform=True)
    photo = await both.media.share(member, group_id)
    report_id = await both.report(owner, group_id, photo.photo_id)
    for _ in range(2):
        await both.media.call(administrator, "DeleteReportedPhoto",
                              m.DeleteReportedPhotoRequest(report_id=report_id, reason="spam"))
    assert await both.media.album(owner, group_id) == []
    (entry,) = await both.audited(photo.photo_id)
    assert (entry.operation, entry.reason, entry.report_id, entry.organization_ids) == (
        "REPORTED_PHOTO_DELETED", "spam", report_id, [])


async def test_a_report_about_a_photo_of_another_group_reaches_nothing(both, fails):
    """Group does not know photos, so it accepts any photo's ID."""
    group_id, _, member = await both.new_group()
    other_group, stranger, _ = await both.new_group()
    administrator = both.people.new(platform=True)
    photo = await both.media.share(member, group_id)
    report_id = await both.report(stranger, other_group, photo.photo_id)
    with fails("NOT_FOUND"):
        await both.media.call(administrator, "ViewReportedPhoto", view(report_id))
    await both.media.call(administrator, "DeleteReportedPhoto", m.DeleteReportedPhotoRequest(report_id=report_id, reason="x"))
    assert await both.media.album(member, group_id) == [photo.photo_id]
    assert await both.audited(photo.photo_id) == []
