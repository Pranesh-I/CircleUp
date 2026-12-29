"""Expense and the real Group service together: two servers, two databases, mTLS, and only Identity is a fake (CU-090)."""
from __future__ import annotations

import uuid

import pytest
from conftest import World, expense_service
from fakes import FakeIdentityService
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

from circleup.expense.v1 import expense_pb2 as m
from circleup.group.v1 import group_pb2 as g
from circleup.group.v1 import group_pb2_grpc
from circleup.identity.v1 import identity_pb2 as i
from circleup.identity.v1 import identity_pb2_grpc
from circleup_db import migrate, session_factory
from circleup_db.testing import admin_url, disposable_database
from circleup_grpc import secure_channel
from circleup_grpc.context import actor_var
from circleup_grpc.testing import client_tls, serve, signed_actor
from group_svc.app import Dependencies as GroupDependencies
from group_svc.identity import IdentityClient
from group_svc.rules import StoredRules
from group_svc.service import GroupService


@pytest.fixture(scope="session")
def group_database():
    with disposable_database("group_svc", admin_url()) as created:
        migrate.upgrade("group_svc", created.migrator)
        yield created


class People(FakeIdentityService):
    """Everybody is an active adult without an organization."""

    async def CheckEligibility(self, request, context):
        return i.CheckEligibilityResponse(age_eligible=True, contact_verified=True, status=i.ACCOUNT_STATUS_ACTIVE, region="IN",
                                          platform_role=i.PLATFORM_ROLE_NONE)


@pytest.fixture
async def both(db_engine, group_database, pki):
    """The world with the real Group, and a function that calls Group as the gateway."""
    people, engine = People(), create_async_engine(group_database.app.url, poolclass=NullPool)

    def connect(service, port, workload):
        return secure_channel(service, client_tls(workload, pki), host="127.0.0.1", port=port, retries=False)

    async with (serve("identity-svc", [lambda s: identity_pb2_grpc.add_IdentityServiceServicer_to_server(people, s)], pki) as one,
                connect("identity-svc", one, "group-svc") as to_identity):
        service = GroupService(GroupDependencies(session_factory(engine), IdentityClient(to_identity), StoredRules()))
        async with (serve("group-svc", [lambda s: group_pb2_grpc.add_GroupServiceServicer_to_server(service, s)], pki) as two,
                    connect("group-svc", two, "api-gateway") as gateway,
                    expense_service(session_factory(db_engine), two, one, pki) as stub):
            groups = group_pb2_grpc.GroupServiceStub(gateway)

            async def group(account_id: str, method: str, request):
                token = actor_var.set(signed_actor(pki, account_id))
                try:
                    return await getattr(groups, method)(request)
                finally:
                    actor_var.reset(token)

            yield World(session_factory(db_engine), None, people, stub, pki), group
    await engine.dispose()


async def test_debts_outlive_membership_and_the_group(both, fails):
    world, group = both
    owner, member = sorted(str(uuid.uuid4()) for _ in range(2))
    group_id = (await group(owner, "CreateGroup", g.CreateGroupRequest(name="Trip"))).group.group_id
    with fails("FAILED_PRECONDITION", "GROUP_NOT_ACTIVE"):  # still alone
        await world.spend(owner, group_id, 100, [owner])
    invitation = await group(owner, "CreateInvitation", g.CreateInvitationRequest(
        group_id=group_id, channel=g.INVITATION_CHANNEL_LINK))
    await group(member, "AcceptInvitation", g.AcceptInvitationRequest(token=invitation.token))
    spent = await world.spend(owner, group_id, 100, [owner, member])
    assert await world.balances(member, group_id) == {owner: 50, member: -50}
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await world.balances(str(uuid.uuid4()), group_id)

    await group(member, "LeaveGroup", g.LeaveGroupRequest(group_id=group_id))
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await world.balances(member, group_id)
    with fails("FAILED_PRECONDITION"):
        await world.change(owner, spent)
    await world.settle(group_id, member, owner, 20)
    assert await world.owed(member, group_id) == {owner: -30}

    await group(owner, "CloseGroup", g.CloseGroupRequest(group_id=group_id))
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await world.call(owner, "ListExpenses", m.ListExpensesRequest(group_id=group_id))
    await world.settle(group_id, member, owner, 30)
    assert len(await world.settlements(owner, group_id)) == len(await world.settlements(member, group_id)) == 2
    assert await world.owed(owner, group_id) == {} == await world.books(group_id)
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await world.settlements(str(uuid.uuid4()), group_id)
