"""CU-022: organizations, roles, invitations and the last administrator."""
from __future__ import annotations

import argparse
import asyncio
import uuid

import pytest
from sqlalchemy import select, update

from circleup.common.v1 import audit_pb2
from circleup.group.v1 import group_pb2
from circleup.identity.v1 import identity_pb2 as pb
from circleup_grpc.testing import signed_actor
from identity_svc import operator
from identity_svc.models import Account, Invitation

EMAIL, ADMIN, MEMBER = pb.CONTACT_KIND_EMAIL, pb.ORGANIZATION_ROLE_ADMIN, pb.ORGANIZATION_ROLE_MEMBER
UNKNOWN = str(uuid.UUID(int=0))
LAST = "LAST_ORGANIZATION_ADMIN"


async def test_platform_administrator_creates_and_everyone_lists_their_own(world):
    root, ann = await world.account(platform_admin=True), await world.account()
    created = (await world.call("CreateOrganization", root, name=" Pilot ", region="IN")).organization
    assert (created.name, created.region, created.member_count) == ("Pilot", "IN", 0)
    for bad in ({"name": "", "region": "IN"}, {"name": "X", "region": ""}, {"name": "X", "region": "india"}):
        assert await world.refused("CreateOrganization", root, **bad) == "INVALID_ARGUMENT"
    mine = await world.organization(members=[ann], name="Mine")
    assert [o.organization_id for o in (await world.call("ListOrganizations", ann)).organizations] == [mine]
    first = await world.call("ListOrganizations", root, page_size=1)
    second = await world.call("ListOrganizations", root, page_size=1, page_token=first.next_page_token)
    assert {first.organizations[0].name, second.organizations[0].name} == {"Pilot", "Mine"} and not second.next_page_token
    assert (await world.call("GetOrganization", ann, organization_id=mine)).organization.member_count == 1


async def test_administrator_renames_and_lists_members_in_pages(world):
    boss = await world.account("Boss")
    others = [await world.account(f"M{i}") for i in range(3)]
    organization = await world.organization(admins=[boss], members=others)
    assert (await world.call("UpdateOrganization", boss, organization_id=organization, name="New")).organization.name == "New"
    seen, token = [], ""
    while True:
        page = await world.call("ListOrganizationMembers", boss, organization_id=organization, page_size=2, page_token=token)
        seen += [(m.profile.account_id, m.role) for m in page.members]
        token = page.next_page_token
        if not token:
            break
    assert sorted(seen) == sorted([(boss, ADMIN), *((o, MEMBER) for o in others)])


@pytest.mark.parametrize("action", ["leave", "step down", "remove"])
async def test_the_last_administrator_must_stay(world, action):
    boss, member, asleep = await world.account(), await world.account(), await world.account(status="SUSPENDED")
    organization = await world.organization(admins=[boss, asleep], members=[member])
    calls = {"leave": ("LeaveOrganization", {}), "step down": ("SetOrganizationMemberRole", {"account_id": boss, "role": MEMBER}),
             "remove": ("RemoveOrganizationMember", {"account_id": boss})}
    method, fields = calls[action]
    assert await world.refused(method, boss, organization_id=organization, **fields) == LAST, "a suspended one does not count"
    assert (await world.roles(organization))[boss] == "ADMIN" and not await world.audits()
    await world.call("SetOrganizationMemberRole", boss, organization_id=organization, account_id=member, role=ADMIN)
    await world.call(method, boss, organization_id=organization, **fields)
    assert (await world.roles(organization)).get(boss) == ("MEMBER" if action == "step down" else None)


@pytest.mark.parametrize("round_", range(5))
async def test_two_administrators_leaving_at_once_leave_one_behind(world, round_):
    a, b = await world.account(), await world.account()
    organization = await world.organization(admins=[a, b])
    results = await asyncio.gather(
        world.call("LeaveOrganization", a, organization_id=organization),
        world.call("SetOrganizationMemberRole", b, organization_id=organization, account_id=b, role=MEMBER)
        if round_ % 2 else world.call("LeaveOrganization", b, organization_id=organization), return_exceptions=True)
    assert sum(isinstance(r, Exception) for r in results) == 1, results
    assert list((await world.roles(organization)).values()).count("ADMIN") == 1


async def test_platform_administrator_restores_an_organization(world):
    root, member = await world.account(platform_admin=True), await world.account()
    asleep = await world.account(status="SUSPENDED")
    organization = await world.organization(members=[member, asleep])
    fields = {"organization_id": organization, "account_id": member, "role": ADMIN}
    assert await world.refused("SetOrganizationMemberRole", root, **fields) == "INVALID_ARGUMENT", "a reason is required"
    outsider = await world.account()
    assert await world.refused("SetOrganizationMemberRole", root, reason="x", **{**fields, "account_id": outsider}) == "NOT_FOUND"
    assert await world.refused("SetOrganizationMemberRole", root, reason="x", **{**fields, "account_id": asleep}
                               ) == "ACCOUNT_NOT_ACTIVE"
    assert not await world.audits()
    for _ in range(2):  # a repeat changes nothing
        assert (await world.call("SetOrganizationMemberRole", root, reason="Lost", **fields)).member.role == ADMIN
    [entry] = await world.audits()
    assert (entry.operation, entry.actor_account_id, entry.target_id, entry.reason, list(entry.organization_ids)) == (
        audit_pb2.AUDIT_OPERATION_ORGANIZATION_ADMIN_APPOINTED, root, member, "Lost", [organization])
    assert await world.refused("SetOrganizationMemberRole", root, reason="x", **{**fields, "role": MEMBER}) == "PERMISSION_DENIED"


async def test_appointment_and_audit_are_one_transaction(world, monkeypatch):
    from identity_svc.models import messaging

    async def broken(*_):
        raise RuntimeError

    root, member = await world.account(platform_admin=True), await world.account()
    organization = await world.organization(members=[member])
    monkeypatch.setattr(messaging, "publish", broken)
    assert await world.refused("SetOrganizationMemberRole", root, organization_id=organization, account_id=member, role=ADMIN,
                               reason="x") == "INTERNAL"
    assert await world.roles(organization) == {member: "MEMBER"}


@pytest.mark.parametrize("leaves", [True, False])
async def test_removal_ends_every_right_with_the_next_request(world, leaves):
    boss, other = await world.account(), await world.account("Other")
    organization = await world.organization(admins=[boss, other])
    await world.call("ListOrganizationMembers", other, organization_id=organization)
    if leaves:
        await world.call("LeaveOrganization", other, organization_id=organization)
    else:
        await world.call("RemoveOrganizationMember", boss, organization_id=organization, account_id=other)
    for method, fields in (("GetOrganization", {}), ("ListOrganizationMembers", {}), ("UpdateOrganization", {"name": "X"}),
                           ("ListOrganizationInvitations", {}), ("RemoveOrganizationMember", {"account_id": boss}),
                           ("CreateOrganizationInvitation", {"kind": EMAIL, "address": "x@example.com"})):
        assert await world.refused(method, other, organization_id=organization, **fields) == "NOT_FOUND", method
    assert await world.refused("AdminListAccounts", other) == "PERMISSION_DENIED"
    facts = await world.call("CheckEligibility", workload="group-svc", account_id=other)
    assert facts.status == pb.ACCOUNT_STATUS_ACTIVE and not facts.organizations, "the account itself stays"
    assert (await world.call("GetMyAccount", other)).account.display_name == "Other"
    [entry] = await world.audits()
    assert (entry.operation, entry.target_id, entry.reason) == (
        audit_pb2.AUDIT_OPERATION_ORGANIZATION_MEMBER_REMOVED, other, "")
    assert entry.actor_account_id == (other if leaves else boss)


async def invite(world, boss, organization, address="ann@example.com"):
    reply = await world.call("CreateOrganizationInvitation", boss, organization_id=organization, kind=EMAIL, address=address)
    return reply.invitation_id, world.messages.sent[-1][2]["token"]


async def test_existing_account_accepts_and_repeats(world):
    boss, ann = await world.account(), await world.account(email="ann@example.com")
    organization = await world.organization(admins=[boss], region="IN-KA")
    key, token = await invite(world, boss, organization)
    [shown] = (await world.call("ListMyOrganizationInvitations", ann)).invitations
    assert (shown.invitation_id, shown.organization_name, shown.address_hint) == (key, "Pilot", "a***@example.com")
    accepted = await world.call("AcceptOrganizationInvitation", ann, invitation_id=key)
    assert (accepted.membership.organization_id, accepted.membership.role, accepted.membership.region) == (
        organization, MEMBER, "IN-KA")
    assert world.group.asked == [("IN-KA", organization)]
    world.group.down = True
    assert await world.call("AcceptOrganizationInvitation", ann, token=token) == accepted, "a repeat needs nothing new"
    assert not (await world.call("ListMyOrganizationInvitations", ann)).invitations
    assert (await world.call("GetMyAccount", ann)).account.organizations[0].region == "IN-KA"
    facts = await world.call("CheckEligibility", workload="group-svc", account_id=ann)
    assert facts.region == "IN", "the account keeps the region of its first organization"
    await world.call("RemoveOrganizationMember", boss, organization_id=organization, account_id=ann)
    assert await world.refused("AcceptOrganizationInvitation", ann, token=token) == "INVITATION_INVALID", "no way back in"


async def test_joining_checks_the_organizations_age_rules(world):
    boss, ann = await world.account(), await world.account(email="ann@example.com")
    organization = await world.organization(admins=[boss])
    key, _ = await invite(world, boss, organization)
    world.group.rules = group_pb2.RuleSet(registration_minimum_age=60)
    assert await world.refused("AcceptOrganizationInvitation", ann, invitation_id=key) == "AGE_NOT_ELIGIBLE"
    world.group.down = True
    assert await world.refused("AcceptOrganizationInvitation", ann, invitation_id=key) == "UNAVAILABLE"
    assert ann not in await world.roles(organization)


async def test_a_forwarded_invitation_does_not_work(world):
    boss, eve = await world.account(), await world.account(email="eve@example.com")
    organization = await world.organization(admins=[boss])
    key, token = await invite(world, boss, organization)
    for method in ("AcceptOrganizationInvitation", "DeclineOrganizationInvitation"):
        assert await world.refused(method, eve, token=token) == "CONTACT_NOT_VERIFIED"
        assert await world.refused(method, eve, invitation_id=key) == "INVITATION_INVALID", "an ID reveals nothing"
        assert await world.refused(method, eve) == "INVALID_ARGUMENT"
    assert not (await world.call("ListMyOrganizationInvitations", eve)).invitations


async def test_invitations_end(world):
    boss, ann = await world.account(), await world.account(email="ann@example.com")
    organization = await world.organization(admins=[boss])

    async def listed(**fields):
        reply = await world.call("ListOrganizationInvitations", boss, organization_id=organization, **fields)
        return {i.invitation_id: pb.OrganizationInvitationStatus.Name(i.status).rsplit("_", 1)[1] for i in reply.invitations}

    replaced, old = await invite(world, boss, organization)
    revoked, token = await invite(world, boss, organization)
    assert await world.refused("AcceptOrganizationInvitation", ann, token=old) == "INVITATION_INVALID", "a newer one replaced it"
    for _ in range(2):
        await world.call("RevokeOrganizationInvitation", boss, organization_id=organization, invitation_id=revoked)
    assert await world.refused("AcceptOrganizationInvitation", ann, token=token) == "INVITATION_INVALID"
    declined, token = await invite(world, boss, organization)
    for _ in range(2):
        await world.call("DeclineOrganizationInvitation", ann, token=token)
    assert await world.refused("RevokeOrganizationInvitation", boss, organization_id=organization, invitation_id=declined
                               ) == "INVITATION_INVALID"
    late, token = await invite(world, boss, organization)
    assert await listed(status=pb.ORGANIZATION_INVITATION_STATUS_PENDING) == {late: "PENDING"}
    world.now += world.settings.invitation_lifetime
    assert await world.refused("AcceptOrganizationInvitation", ann, token=token) == "INVITATION_EXPIRED"
    assert await listed() == {replaced: "REVOKED", revoked: "REVOKED", declined: "DECLINED", late: "EXPIRED"}
    assert await listed(status=pb.ORGANIZATION_INVITATION_STATUS_EXPIRED) == {late: "EXPIRED"}
    assert not await listed(status=pb.ORGANIZATION_INVITATION_STATUS_PENDING)


async def test_tokens_are_stored_as_hashes_and_unsent_invitations_vanish(world):
    boss = await world.account()
    organization = await world.organization(admins=[boss])
    _, token = await invite(world, boss, organization)
    async with world.sessions() as session:
        [row] = list(await session.scalars(select(Invitation)))
        assert token.encode() not in row.token_hash and len(row.token_hash) == 32
    world.messages.down = True
    assert await world.refused("CreateOrganizationInvitation", boss, organization_id=organization, kind=EMAIL,
                               address="b@example.com") == "UNAVAILABLE"
    async with world.sessions() as session:
        assert len(list(await session.scalars(select(Invitation)))) == 1


async def test_operator_starts_from_an_empty_system(world):
    """Nobody can be invited before somebody exists; the command line breaks the circle."""
    async def command(*arguments):
        return await operator.execute(operator.parser().parse_args(arguments), world.sessions, world.settings)

    organization = (await command("create-organization", "--name", "Pilot", "--region", "IN")).split()[1]
    token = (await command("invite", "--organization", organization, "--email", "Ann@example.com")).split()[-1]
    ann = (await world.call("RegisterAccount", signed_actor(world.pki, "", "s1", ["email:ann@example.com"]), display_name="Ann",
                            date_of_birth="1990-01-01", organization_invitation_token=token)).account.account_id
    await command("grant-platform-admin", "--account", ann)
    await world.call("SetOrganizationMemberRole", ann, organization_id=organization, account_id=ann, role=ADMIN, reason="Pilot")
    assert await world.roles(organization) == {ann: "ADMIN"}
    for bad in (("invite", "--organization", UNKNOWN, "--email", "a@example.com"), ("grant-platform-admin", "--account", "x")):
        with pytest.raises(SystemExit):
            await command(*bad)
    assert isinstance(operator.parser(), argparse.ArgumentParser)


async def test_suspended_member_cannot_become_administrator(world):
    boss, member = await world.account(), await world.account()
    organization = await world.organization(admins=[boss], members=[member])
    async with world.sessions.begin() as session:
        await session.execute(update(Account).where(Account.id == uuid.UUID(member)).values(status="SUSPENDED"))
    assert await world.refused("SetOrganizationMemberRole", boss, organization_id=organization, account_id=member, role=ADMIN
                               ) == "ACCOUNT_NOT_ACTIVE"
