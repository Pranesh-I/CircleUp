"""CU-065: invitation replay, joining at the same moment, groups under their minimum, and the last owner.

The basic cases are in test_invitations.py, test_manage_invitations.py, test_leaving.py and test_ownership.py.
These cross them with each other.
"""
from __future__ import annotations

import uuid

import pytest
from sqlalchemy import func, select
from test_addressed_invitations import accept, invited, new_address, send
from test_invitations import outcomes, set_group
from test_leaving import leave, requests
from test_ownership import close, owner_of, transfer

from circleup.common.v1 import actions_pb2
from circleup.group.v1 import group_pb2 as g
from group_svc.models import Membership

PENDING, ACTIVE, RESTRICTED = g.GROUP_STATUS_PENDING, g.GROUP_STATUS_ACTIVE, g.GROUP_STATUS_RESTRICTED


async def current_members(world, group_id) -> list[str]:
    async with world.sessions() as session:
        return list(await session.scalars(select(Membership.account_id).where(
            Membership.group_id == uuid.UUID(group_id), Membership.end_time.is_(None))))


# --- replay ---

@pytest.mark.parametrize("how", ["left", "removed"])
@pytest.mark.parametrize("addressed", [True, False])
async def test_a_used_invitation_never_brings_anybody_back(world, fails, how, addressed):
    if addressed:
        _, owner, ann, group_id, used = await invited(world)
        join = accept
    else:
        group_id, (owner,) = await world.group_of(1)
        ann, used = world.person(), await world.invite(owner, group_id)

        def join(world, person, token):
            return world.accept(person, token)
    await join(world, ann, used)
    await (leave(world, ann, group_id) if how == "left" else world.remove(owner, group_id, ann))
    before = await world.get(owner, group_id)
    for person in (ann, world.person()):
        with fails("NOT_FOUND", "INVITATION_INVALID"):
            await join(world, person, used)
    assert set(await outcomes(*(join(world, ann, used) for _ in range(5)))) == {"INVITATION_INVALID"}
    assert await world.get(owner, group_id) == before and await current_members(world, group_id) == [owner]


async def test_the_same_person_replaying_at_the_same_moment_joins_once(world):
    group_id, (owner,) = await world.group_of(1)
    ann, token = world.person(), await world.invite(owner, group_id)
    assert set(await outcomes(*(world.accept(ann, token) for _ in range(6)))) == {""}
    group = await world.get(owner, group_id)
    assert (group.member_count, group.version) == (2, 2)


# --- the last seat ---

async def test_the_last_seat_with_links_and_addressed_invitations(world):
    world.rules.rules.group_maximum_size = 3
    group_id, (owner, _) = await world.group_of(2)
    calls = [world.accept(world.person(), await world.invite(owner, group_id)) for _ in range(3)]
    for _ in range(3):
        address = new_address()
        person = world.person(contacts=(address,))
        invitation = (await send(world, owner, group_id, address)).invitation
        calls.append(accept(world, person, invitation.invitation_id))
    assert await outcomes(*calls) == [""] + ["GROUP_FULL"] * 5
    assert len(await current_members(world, group_id)) == 3


async def test_a_seat_that_becomes_free_is_given_once(world):
    world.rules.rules.group_maximum_size = 3
    for _ in range(4):
        group_id, (owner, ann, _) = await world.group_of(3)
        tokens = [await world.invite(owner, group_id) for _ in range(4)]
        result = await outcomes(leave(world, ann, group_id), *(world.accept(world.person(), t) for t in tokens))
        joined = result.count("") - 1
        assert joined in (0, 1) and result.count("GROUP_FULL") == 4 - joined
        assert len(await current_members(world, group_id)) == 2 + joined


async def test_a_lowered_maximum_admits_nobody_and_removes_nobody(world, fails):
    group_id, (owner, *_) = await world.group_of(4)
    token = await world.invite(owner, group_id)
    world.rules.rules.group_maximum_size = 3
    with fails("RESOURCE_EXHAUSTED", "GROUP_FULL"):
        await world.accept(world.person(), token)
    group = await world.get(owner, group_id)
    assert (group.member_count, group.status) == (4, ACTIVE)


# --- under the minimum ---

async def test_states_around_the_minimum(world, caller):
    """PENDING until large enough for the first time, afterwards RESTRICTED. New activity needs ACTIVE."""
    world.rules.rules.group_minimum_size = 3
    group_id, (owner, ann) = await world.group_of(2)

    async def state() -> tuple[int, bool, bool]:
        async with caller("expense-svc") as stub:
            allowed = [(await stub.Authorize(g.AuthorizeRequest(account_id=owner, group_id=group_id, action=a))).allowed
                       for a in (actions_pb2.ACTION_EXPENSE_CREATE, actions_pb2.ACTION_SETTLEMENT_PROPOSE)]
        return (await world.get(owner, group_id)).status, *allowed

    assert await state() == (PENDING, False, True)
    await leave(world, ann, group_id)
    assert await state() == (PENDING, False, True) and all(j.payload["account_id"] for j in await requests(world, group_id))
    for person in (ann, world.person()):
        await world.accept(person, await world.invite(owner, group_id))
    assert await state() == (ACTIVE, True, True)
    await world.remove(owner, group_id, ann)
    assert await state() == (RESTRICTED, False, True)
    world.rules.rules.group_minimum_size = 2
    assert await state() == (ACTIVE, True, True), "a rule applies to the next decision"
    world.rules.rules.group_minimum_size = 5
    assert await state() == (RESTRICTED, False, True)


async def test_members_leaving_at_the_same_moment_restrict_the_group_once(world):
    world.rules.rules.group_minimum_size = 3
    group_id, (owner, *others) = await world.group_of(4)
    before = await world.get(owner, group_id)
    assert await outcomes(*(leave(world, person, group_id) for person in others)) == [""] * 3
    after = await world.get(owner, group_id)
    assert (after.member_count, after.status, after.version) == (1, RESTRICTED, before.version + 3)
    everybody = [j for j in await requests(world, group_id) if not j.payload.get("account_id")]
    assert sorted(j.name for j in everybody) == ["revoke_participants", "revoke_sharing"], "only the step below the minimum"


# --- the last owner ---

async def test_the_owner_cannot_leave_others_behind_even_when_they_act_at_once(world):
    for _ in range(4):
        group_id, (olga, ann) = await world.group_of(2)
        token = await world.invite(olga, group_id)
        await outcomes(leave(world, olga, group_id), leave(world, ann, group_id), close(world, olga, group_id),
                       world.accept(world.person(), token))
        owner, current, closed = await owner_of(world, group_id)
        members = await current_members(world, group_id)
        assert owner == olga and current != closed
        assert (members == []) if closed else (olga in members)


async def test_a_transfer_to_somebody_who_leaves_or_is_removed_at_that_moment(world):
    for end in ("leave", "remove"):
        for _ in range(3):
            group_id, (olga, ann, _) = await world.group_of(3)
            await outcomes(transfer(world, olga, group_id, ann),
                           leave(world, ann, group_id) if end == "leave" else world.remove(olga, group_id, ann))
            owner, current, closed = await owner_of(world, group_id)
            assert current and not closed and owner in await current_members(world, group_id)


async def test_the_owner_of_a_suspended_group_with_members_stays(world, fails):
    group_id, (olga, ann) = await world.group_of(2)
    await set_group(world, group_id, suspend_time=func.now())
    with fails("FAILED_PRECONDITION", "OWNER_MUST_TRANSFER"):
        await leave(world, olga, group_id)
    await leave(world, ann, group_id)
    await leave(world, olga, group_id)
    assert await owner_of(world, group_id) == (olga, False, True)
