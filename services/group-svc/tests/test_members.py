"""CU-039: members, roles and who may see whose profile."""
from __future__ import annotations

import uuid

from sqlalchemy import select

from circleup.group.v1 import group_pb2 as g
from circleup.identity.v1 import identity_pb2 as i
from group_svc.models import Membership


async def test_members_are_listed_with_their_role_longest_standing_first(world):
    group_id, people = await world.group_of(5)
    token, seen = "", []
    while True:
        reply = await world.call(people[2], "ListMembers", g.ListMembersRequest(group_id=group_id, page_size=2, page_token=token))
        seen += reply.members
        token = reply.next_page_token
        if not token:
            break
    assert [m.account_id for m in seen] == people
    assert [m.role for m in seen] == [g.MEMBER_ROLE_OWNER] + [g.MEMBER_ROLE_MEMBER] * 4
    assert all(m.join_time.seconds for m in seen)


async def test_only_current_members_can_list(world, fails):
    group_id, (owner, former) = await world.group_of(2)
    await world.remove(owner, group_id, former)
    reply = await world.call(owner, "ListMembers", g.ListMembersRequest(group_id=group_id))
    assert [m.account_id for m in reply.members] == [owner]
    for account_id in (former, world.person()):
        with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
            await world.call(account_id, "ListMembers", g.ListMembersRequest(group_id=group_id))


async def test_only_the_owner_removes_members(world, fails):
    organization = {"organizations": {"org-1": ("IN", i.ORGANIZATION_ROLE_ADMIN)}}
    owner = world.person(**organization)
    group_id = (await world.create(owner, organization_id="org-1")).group_id
    member, other = world.person(), world.person()
    for account_id in (member, other):
        await world.accept(account_id, await world.invite(owner, group_id))
    with fails("PERMISSION_DENIED"):
        await world.remove(member, group_id, other)
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await world.remove(world.person(**organization), group_id, other)  # an administrator of the organization
    administrator = world.person(**organization)
    await world.accept(administrator, await world.invite(owner, group_id))
    with fails("PERMISSION_DENIED"):
        await world.remove(administrator, group_id, other)  # one who is a member has a member's rights, never more
    assert (await world.get(owner, group_id)).member_count == 4


async def test_removal_is_recorded_and_updates_the_group(world, fails):
    group_id, (owner, member, other) = await world.group_of(3)
    before = await world.get(owner, group_id)
    await world.remove(owner, group_id, other)
    after = await world.get(owner, group_id)
    assert (after.member_count, after.version, after.status) == (2, before.version + 1, g.GROUP_STATUS_ACTIVE)
    async with world.sessions() as session:
        kept = (await session.scalars(select(Membership).where(Membership.account_id == other))).one()
    assert kept.end_time and str(kept.group_id) == group_id, "former memberships stay on record"
    for target in (other, world.person(), "x\x00", ""):
        with fails("NOT_FOUND", "NOT_A_MEMBER"):
            await world.remove(owner, group_id, target)
    await world.remove(owner, group_id, member)
    assert (await world.get(owner, group_id)).status == g.GROUP_STATUS_RESTRICTED
    with fails("FAILED_PRECONDITION", "OWNER_MUST_TRANSFER"):
        await world.remove(owner, group_id, owner)


async def test_profiles_are_visible_only_within_a_current_group(world, caller, fails):
    group_id, (owner, member, former) = await world.group_of(3)
    _, (stranger, _) = await world.group_of(2)
    await world.remove(owner, group_id, former)
    world.identity.calls.clear()

    async with caller("identity-svc") as stub:
        async def visible(account_id, *targets):
            reply = await stub.AuthorizeProfiles(g.AuthorizeProfilesRequest(account_id=account_id, target_account_ids=targets))
            return set(reply.visible_account_ids)

        everyone = (owner, member, former, stranger, "unknown", "x\x00")
        assert await visible(member, *everyone) == {owner, member, former}
        assert await visible(former, *everyone) == set(), "a former member sees nobody"
        assert await visible(stranger, owner) == await visible("", owner) == await visible("x\x00", owner) == set()
        assert world.identity.calls == [], "Identity asks this, so asking back would be a loop"
        with fails("INVALID_ARGUMENT"):
            await visible(member, *(str(uuid.uuid4()) for _ in range(501)))
    with fails("PERMISSION_DENIED", "PEER_NOT_AUTHORIZED"):
        await world.stub.AuthorizeProfiles(g.AuthorizeProfilesRequest(account_id=member, target_account_ids=[owner]))
