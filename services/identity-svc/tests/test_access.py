"""CU-029, CU-031: who may call what, over real mTLS, and denials across organizations."""
from __future__ import annotations

import uuid

import grpc
import pytest

from circleup.identity.v1 import identity_pb2 as pb
from circleup_grpc import PrincipalSigner, error_reason
from circleup_grpc.context import PRINCIPAL_KEY, Actor
from circleup_grpc.interceptors import method_callers, required_principal
from circleup_grpc.registry import CALLER_WORKLOADS, SERVICE_PEERS
from circleup_grpc.testing import client_tls, signed_actor

SERVICE = pb.DESCRIPTOR.services_by_name["IdentityService"]
METHODS = [m.name for m in SERVICE.methods]
PUBLIC = [m for m in METHODS if required_principal(f"/{SERVICE.full_name}/{m}")]
INTERNAL = [m for m in METHODS if m not in PUBLIC]
EMAIL = pb.CONTACT_KIND_EMAIL


def test_the_internal_methods_and_their_callers():
    assert {m: set(method_callers(f"/{SERVICE.full_name}/{m}")) for m in INTERNAL} == {
        "ResolvePrincipal": {"api-gateway"}, "CheckEligibility": {"group-svc", "notification-svc"},
        "CheckEligibilityBatch": {"api-gateway", "group-svc"},
        "GetProfilesForService": {"expense-svc", "group-svc", "notification-svc"},
        "GetDeliveryContacts": {"notification-svc"}, "GetContactReference": {"group-svc"},
        "GetMyContactReferences": {"group-svc"}}


async def test_every_workload_is_refused_what_it_may_not_call(world):
    account = await world.account()
    for workload in sorted(CALLER_WORKLOADS):
        for method in METHODS:
            allowed = workload in SERVICE_PEERS["identity-svc"] and workload in method_callers(f"/{SERVICE.full_name}/{method}")
            if not allowed:
                assert await world.refused(method, account, workload=workload) == "PEER_NOT_AUTHORIZED", (workload, method)


@pytest.mark.parametrize("certificate", ["no-uri", "foreign-domain"])
async def test_a_certificate_without_a_clear_identity_is_refused(world, certificate):
    assert await world.refused("GetMyAccount", await world.account(), workload=certificate) == "PEER_IDENTITY_MISSING"


async def test_a_certificate_of_another_authority_cannot_connect(world):
    with pytest.raises(grpc.aio.AioRpcError) as info:
        await world.call("GetMyAccount", workload="untrusted-client")
    assert info.value.code() == grpc.StatusCode.UNAVAILABLE and error_reason(info.value) is None


async def test_public_methods_refuse_an_unsigned_or_forged_user(world):
    """The caller holds the gateway's own certificate: a compromised gateway cannot become somebody."""
    victim = await world.account(platform_admin=True)
    forged = PrincipalSigner(client_tls("api-gateway", world.pki)).sign(victim, "s")
    stub = await world.stub()
    for method in PUBLIC:
        assert await world.refused(method) == "UNAUTHENTICATED", method
        assert await world.refused(method, Actor(victim, "s", token=forged)) == "UNAUTHENTICATED", method
        if method != "RegisterAccount":
            assert await world.refused(method, signed_actor(world.pki, "", "s")) == "ACCOUNT_NOT_REGISTERED", method
    with pytest.raises(grpc.aio.AioRpcError) as info:
        await stub.SuspendAccount(pb.SuspendAccountRequest(account_id=victim, reason="x"), metadata=(
            ("circleup-actor-id", victim), (PRINCIPAL_KEY, "")))
    assert error_reason(info.value) == "UNAUTHENTICATED"


async def test_an_account_that_does_not_exist_has_no_rights(world):
    for account in (str(uuid.uuid4()), "x"):
        assert await world.refused("GetMyAccount", account) == "ACCOUNT_NOT_ACTIVE"


@pytest.fixture
async def two(world):
    """Two organizations with an administrator and a member each."""
    result = {}
    for name in "ab":
        admin, member = await world.account(f"Admin {name}"), await world.account(f"Member {name}", email=f"{name}@example.com")
        result[name] = (await world.organization(admins=[admin], members=[member], name=name), admin, member)
    return result


async def test_administrators_have_no_rights_in_another_organization(world, two):
    organization, admin_b, member_b = two["b"]
    intruder = two["a"][1]
    reply = await world.call("CreateOrganizationInvitation", admin_b, organization_id=organization, kind=EMAIL,
                             address="n@example.com")
    for method, fields in {
        "GetOrganization": {}, "UpdateOrganization": {"name": "Mine now"}, "ListOrganizationMembers": {},
        "SetOrganizationMemberRole": {"account_id": intruder, "role": pb.ORGANIZATION_ROLE_ADMIN, "reason": "x"},
        "RemoveOrganizationMember": {"account_id": member_b}, "LeaveOrganization": {}, "ListOrganizationInvitations": {},
        "CreateOrganizationInvitation": {"kind": EMAIL, "address": "x@example.com"},
        "RevokeOrganizationInvitation": {"invitation_id": reply.invitation_id},
    }.items():
        denied = await world.refused(method, intruder, organization_id=organization, **fields)
        assert denied == "NOT_FOUND", method
        missing = await world.refused(method, intruder, organization_id=str(uuid.uuid4()), **fields)
        assert missing == denied, "no hint that it exists"
    # Naming one's own organization does not reach the other's member or invitation.
    own = two["a"][0]
    assert await world.refused("RemoveOrganizationMember", intruder, organization_id=own, account_id=member_b) == "NOT_FOUND"
    assert await world.refused("SetOrganizationMemberRole", intruder, organization_id=own, account_id=member_b,
                               role=pb.ORGANIZATION_ROLE_ADMIN) == "NOT_FOUND"
    assert await world.refused("RevokeOrganizationInvitation", intruder, organization_id=own,
                               invitation_id=reply.invitation_id) == "NOT_FOUND"
    assert await world.roles(organization) == {admin_b: "ADMIN", member_b: "MEMBER"} and not await world.audits()


async def test_members_are_not_administrators(world, two):
    organization, admin, member = two["a"]
    for method, fields in {
        "UpdateOrganization": {"name": "X"}, "ListOrganizationMembers": {}, "RemoveOrganizationMember": {"account_id": admin},
        "SetOrganizationMemberRole": {"account_id": member, "role": pb.ORGANIZATION_ROLE_ADMIN, "reason": "x"},
        "CreateOrganizationInvitation": {"kind": EMAIL, "address": "x@example.com"}, "ListOrganizationInvitations": {},
    }.items():
        assert await world.refused(method, member, organization_id=organization, **fields) == "PERMISSION_DENIED", method
    assert await world.refused("AdminListAccounts", member) == "PERMISSION_DENIED"
    assert await world.refused("AdminGetAccount", member, account_id=member) == "PERMISSION_DENIED"


async def test_only_platform_administrators_act_on_the_platform(world, two):
    _, admin, member = two["a"]
    for account in (admin, member):
        assert await world.refused("SuspendAccount", account, account_id=member, reason="x") == "PERMISSION_DENIED"
        assert await world.refused("ReinstateAccount", account, account_id=member, reason="x") == "PERMISSION_DENIED"
        assert await world.refused("CreateOrganization", account, name="X", region="IN") == "PERMISSION_DENIED"
    assert (await world.call("GetMyAccount", member)).account.status == pb.ACCOUNT_STATUS_ACTIVE


async def test_platform_administrators_do_not_run_organizations(world, two):
    root = await world.account(platform_admin=True)
    organization, _, member = two["a"]
    assert await world.refused("RemoveOrganizationMember", root, organization_id=organization, account_id=member
                               ) == "PERMISSION_DENIED"
    assert await world.refused("ListOrganizationInvitations", root, organization_id=organization) == "PERMISSION_DENIED"


async def test_account_administration_stays_in_scope(world, two):
    organization, admin, member = two["a"]
    other_organization, _, other = two["b"]
    async with world.sessions.begin() as session:
        from identity_svc.models import Membership
        session.add(Membership(organization_id=uuid.UUID(other_organization), account_id=uuid.UUID(member), role="ADMIN"))
    accounts = (await world.call("AdminListAccounts", admin)).accounts
    assert {a.account_id for a in accounts} == {admin, member}
    seen = (await world.call("AdminGetAccount", admin, account_id=member)).account
    assert not seen.contacts and [o.organization_id for o in seen.organizations] == [organization]
    assert await world.refused("AdminGetAccount", admin, account_id=other) == "NOT_FOUND"
    assert await world.refused("AdminListAccounts", admin, organization_id=other_organization) == "NOT_FOUND"
    assert not (await world.call("AdminListAccounts", admin, query="b@example.com")).accounts
    assert not (await world.call("AdminListAccounts", admin, query="a@example.com")).accounts, "contacts cannot be probed"

    root = await world.account("Root", platform_admin=True)
    assert len((await world.call("AdminListAccounts", root)).accounts) == 5
    assert [a.account_id for a in (await world.call("AdminListAccounts", root, query="b@example.com")).accounts] == [other]
    assert [a.display_name for a in (await world.call("AdminListAccounts", root, query="member a")).accounts] == ["Member a"]
    assert not (await world.call("AdminListAccounts", root, query="%")).accounts, "wildcards are plain text"
    full = (await world.call("AdminGetAccount", root, account_id=member)).account
    assert len(full.contacts) == 1 and len(full.organizations) == 2
    assert not (await world.call("AdminListAccounts", root, status=pb.ACCOUNT_STATUS_SUSPENDED)).accounts
