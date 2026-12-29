"""Identity and the real Group service together: two servers, two databases, mTLS in both directions.

The other tests of both services use a fake of each other. This file proves that the real ones agree.
"""
from __future__ import annotations

import time
import uuid

import grpc
import pytest
from conftest import access_token
from sqlalchemy import insert
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

from circleup.common.v1 import actions_pb2
from circleup.group.v1 import group_pb2 as g
from circleup.group.v1 import group_pb2_grpc
from circleup.identity.v1 import identity_pb2 as pb
from circleup_db import migrate, session_factory
from circleup_db.testing import admin_url, disposable_database
from circleup_grpc import error_reason, secure_channel
from circleup_grpc.context import actor_var
from circleup_grpc.principal import PrincipalVerifier
from circleup_grpc.testing import client_tls, serve
from group_svc.app import Dependencies
from group_svc.identity import IdentityClient
from group_svc.models import ActiveRules, Group, Membership, RuleRevision
from group_svc.rules import StoredRules
from group_svc.service import GroupService
from identity_svc import runtime as runtime_module


@pytest.fixture(scope="session")
def group_database():
    with disposable_database("group_svc", admin_url()) as created:
        migrate.upgrade("group_svc", created.migrator)
        yield created


class Both:
    def __init__(self, world, sessions, port, connect) -> None:
        self.world, self.sessions, self.port, self.connect = world, sessions, port, connect
        self.verifier = PrincipalVerifier(client_tls("group-svc", world.pki).ca)

    async def sign_in(self, subject: str, email: str = ""):
        """What the gateway does: exchange the access token for the principal that Identity signed."""
        if email:
            self.world.cognito.users[subject] = {"email": email, "email_verified": "true"}
        reply = await self.world.call("ResolvePrincipal", access_token=access_token(subject))
        return self.verifier.verify(reply.signed_principal)

    async def group(self, method: str, actor, request, workload: str = "api-gateway"):
        async with self.connect("group-svc", self.port, workload) as channel:
            actor_var.set(actor)
            return await getattr(group_pb2_grpc.GroupServiceStub(channel), method)(request)

    async def publish(self, scope: str, scope_id: str, **rules) -> None:
        async with self.sessions.begin() as session:
            revision = RuleRevision(scope=scope, scope_id=scope_id, reason="test", **rules)
            session.add(revision)
            await session.flush()
            await session.merge(ActiveRules(scope=scope, scope_id=scope_id, revision_id=revision.revision_id))

    async def register(self, name: str, email: str, organization: str, admin: str, born: str = "1990-01-01"):
        await self.world.call("CreateOrganizationInvitation", admin, organization_id=organization,
                              kind=pb.CONTACT_KIND_EMAIL, address=email)
        token = self.world.messages.sent[-1][2]["token"]
        subject = uuid.uuid4().hex
        await self.world.call("RegisterAccount", await self.sign_in(subject, email), display_name=name, date_of_birth=born,
                              organization_invitation_token=token)
        return await self.sign_in(subject)


@pytest.fixture
async def both(world, group_database, pki):
    def connect(service, port, workload):
        return secure_channel(service, client_tls(workload, pki), host="127.0.0.1", port=port, retries=False)

    engine = create_async_engine(group_database.app.url, poolclass=NullPool)
    async with connect("identity-svc", world._port, "group-svc") as to_identity:
        service = GroupService(Dependencies(session_factory(engine), IdentityClient(to_identity), StoredRules()))
        async with serve("group-svc", [lambda s: group_pb2_grpc.add_GroupServiceServicer_to_server(service, s)], pki) as port:
            async with connect("group-svc", port, "identity-svc") as to_group:
                runtime = world.handler.runtime
                world.handler.runtime = runtime_module.Runtime(
                    runtime.sessions, runtime.tokens, runtime.signer, runtime_module.GrpcGroup(to_group), runtime.messages,
                    runtime.settings, runtime.now)
                yield Both(world, session_factory(engine), port, connect)
    await engine.dispose()


def refusal(info) -> str:
    return error_reason(info.value) or info.value.code().name


async def test_registration_uses_the_age_rules_that_group_published(both):
    admin = await both.world.account("Admin")
    organization = await both.world.organization(admins=[admin])
    await both.publish("ORGANIZATION", organization, registration_minimum_age=60)
    with pytest.raises(grpc.aio.AioRpcError) as info:
        await both.register("Ann", "ann@age.example", organization, admin)
    assert refusal(info) == "AGE_NOT_ELIGIBLE"
    await both.publish("ORGANIZATION", organization, registration_minimum_age=21)
    assert (await both.register("Ann", "ann@age.example", organization, admin)).account_id


async def test_from_registration_to_a_shared_group_and_suspension(both):
    world = both.world
    admin = await world.account("Admin", platform_admin=True)
    organization = await world.organization(admins=[admin])
    ann = await both.register("Ann", "ann@journey.example", organization, admin)
    ben = await both.register("Ben", "ben@journey.example", organization, admin)

    async def names(actor) -> list[str]:
        reply = await world.call("BatchGetProfiles", actor, account_ids=[ann.account_id, ben.account_id])
        return sorted(p.display_name for p in reply.profiles)

    group = (await both.group("CreateGroup", ann, g.CreateGroupRequest(name="Trip", organization_id=organization))).group
    assert group.status == g.GROUP_STATUS_PENDING
    assert "Ben" not in await names(ann), "no shared group yet"
    token = (await both.group("CreateInvitation", ann, g.CreateInvitationRequest(
        group_id=group.group_id, channel=g.INVITATION_CHANNEL_LINK))).token
    preview = await both.group("ResolveInvitation", ben, g.ResolveInvitationRequest(token=token))
    assert (preview.invitation.inviter_display_name, preview.member_count) == ("Ann", 1)
    joined = (await both.group("AcceptInvitation", ben, g.AcceptInvitationRequest(token=token))).group
    assert (joined.status, joined.member_count) == (g.GROUP_STATUS_ACTIVE, 2)
    assert await names(ann) == ["Ann", "Ben"]

    call = g.AuthorizeRequest(account_id=ben.account_id, group_id=group.group_id, action=actions_pb2.ACTION_CALL_START)

    async def decision():
        reply = await both.group("Authorize", None, call, "call-svc")
        return reply.allowed, reply.denial_reason

    assert await decision() == (True, "")
    await both.publish("ORGANIZATION", organization, join_minimum_age=90)
    assert await decision() == (False, "AGE_NOT_ELIGIBLE"), "a stricter rule applies to the next decision"
    await both.publish("ORGANIZATION", organization, join_minimum_age=18, calls_enabled=False)
    assert await decision() == (False, "FEATURE_DISABLED")
    await both.publish("ORGANIZATION", organization, join_minimum_age=18)
    await world.call("SuspendAccount", admin, account_id=ben.account_id, reason="test")
    assert await decision() == (False, "ACCOUNT_NOT_ACTIVE"), "suspension applies to the next decision"


async def test_an_invitation_to_an_address_reaches_only_its_verified_owner(both):
    """CU-054 with the real contact references: no address leaves Identity, and Group never sees who has it."""
    admin = await both.world.account("Admin")
    organization = await both.world.organization(admins=[admin])
    ann = await both.register("Ann", "ann@contact.example", organization, admin)
    ben = await both.register("Ben", "ben@contact.example", organization, admin)
    eve = await both.register("Eve", "eve@contact.example", organization, admin)
    group = (await both.group("CreateGroup", ann, g.CreateGroupRequest(name="Trip", organization_id=organization))).group

    async def invite(address):
        return (await both.group("CreateInvitation", ann, g.CreateInvitationRequest(
            group_id=group.group_id, channel=g.INVITATION_CHANNEL_EMAIL, address=address))).invitation

    invitation = await invite(" Ben@Contact.example")
    listed = [list((await both.group("ListMyInvitations", who, g.ListMyInvitationsRequest())).invitations) for who in (ben, eve)]
    names = [[(i.invitation_id, i.inviter_display_name) for i in found] for found in listed]
    assert names == [[(invitation.invitation_id, "Ann")], []]
    answer = g.AcceptInvitationRequest(invitation_id=invitation.invitation_id)
    with pytest.raises(grpc.aio.AioRpcError) as info:
        await both.group("AcceptInvitation", eve, answer)
    assert refusal(info) == "INVITATION_INVALID"
    assert (await both.group("AcceptInvitation", ben, answer)).group.member_count == 2
    with pytest.raises(grpc.aio.AioRpcError) as info:
        await invite("not an address")
    assert refusal(info) == "INVALID_ARGUMENT"


async def test_500_sessions_in_500_organizations(both):
    """The largest batch, with stored rules and the real account checks, within the callers' limit (CU-040)."""
    asked, groups, stays = [], [], []
    for number in range(500):
        account, group_id, membership_id = await both.world.account(f"P{number}"), uuid.uuid4(), uuid.uuid4()
        groups.append({"group_id": group_id, "name": "g", "region": "IN", "organization_id": f"o{number}",
                       "owner_membership_id": membership_id})
        stays += [{"membership_id": membership_id, "group_id": group_id, "account_id": account},
                  {"membership_id": uuid.uuid4(), "group_id": group_id, "account_id": str(uuid.uuid4())}]
        asked.append(g.AuthorizeRequest(account_id=account, group_id=str(group_id), action=actions_pb2.ACTION_CALL_JOIN))
    async with both.sessions.begin() as session:
        await session.execute(insert(Group), groups)
        await session.execute(insert(Membership), stays)
    async with both.connect("group-svc", both.port, "call-svc") as channel:
        actor_var.set(None)
        stub, times = group_pb2_grpc.GroupServiceStub(channel), []
        for _ in range(5):
            started = time.perf_counter()
            reply = await stub.AuthorizeSessions(g.AuthorizeSessionsRequest(sessions=asked), timeout=1.0)
            times.append(round(time.perf_counter() - started, 3))
            assert [d.denial_reason for d in reply.decisions] == [""] * 500
    print("AuthorizeSessions with the real Identity, 500 organizations, seconds:", times)
