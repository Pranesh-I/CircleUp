"""CU-034: group list and detail."""
from __future__ import annotations

import uuid

import pytest
from sqlalchemy import func, update

from circleup.group.v1 import group_pb2 as g
from circleup.identity.v1 import identity_pb2 as i
from group_svc.models import Group


async def mark(world, group_id, **values):
    async with world.sessions.begin() as session:
        await session.execute(update(Group).where(Group.group_id == uuid.UUID(group_id)).values(**values))


async def pages(world, account_id, size):
    token, seen = "", []
    while True:
        reply = await world.call(account_id, "ListMyGroups", g.ListMyGroupsRequest(page_size=size, page_token=token))
        assert 0 < len(reply.groups) <= size or not seen
        seen += [x.group_id for x in reply.groups]
        token = reply.next_page_token
        if not token:
            return seen


async def test_list_has_only_my_groups_newest_first(world):
    owner = world.person()
    mine = [(await world.create(owner, name=f"g{n}")).group_id for n in range(4)]
    await world.create(world.person())
    assert await pages(world, owner, 3) == mine[::-1]
    assert await pages(world, owner, 2) == mine[::-1], "no empty page after an exactly full one"
    listed = (await world.call(owner, "ListMyGroups", g.ListMyGroupsRequest())).groups
    assert listed[0] == await world.get(owner, mine[-1])
    assert await pages(world, world.person(), 10) == []


async def test_list_keeps_suspended_groups_and_drops_closed_ones(world):
    owner = world.person()
    group_id = (await world.create(owner)).group_id
    await mark(world, group_id, suspend_time=func.now())
    listed = (await world.call(owner, "ListMyGroups", g.ListMyGroupsRequest())).groups
    assert [x.status for x in listed] == [g.GROUP_STATUS_SUSPENDED], "a member must find it in order to leave"
    await mark(world, group_id, close_time=func.now())
    assert await pages(world, owner, 10) == []


@pytest.mark.parametrize("values", [{"page_size": -1}, {"page_token": "x"}, {"page_token": "é"}, {"page_token": "bnVsbA=="},
                                    {"page_token": "WzEsMl0="}])
async def test_bad_paging_is_refused(world, fails, values):
    with fails("INVALID_ARGUMENT"):
        await world.call(world.person(), "ListMyGroups", g.ListMyGroupsRequest(**values))


async def test_detail_is_for_members_and_hides_whether_a_group_exists(world, fails):
    owner = world.person()
    group = await world.create(owner)
    assert await world.get(owner, group.group_id) == group
    for account_id, target in ((world.person(), group.group_id), (owner, str(uuid.uuid4())), (owner, "x\x00"), (owner, "")):
        with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
            await world.get(account_id, target)


async def test_the_name_for_a_call_notification(world, caller):
    group = await world.create(world.person(), name="Weekend trip")
    async with caller("notification-svc") as stub:
        for group_id, name in ((group.group_id, "Weekend trip"), (str(uuid.uuid4()), ""), ("x\x00", ""), ("", "")):
            assert (await stub.GetGroupName(g.GetGroupNameRequest(group_id=group_id))).name == name


async def test_detail_is_refused_when_suspended_or_unconfirmed(world, fails):
    owner = world.person()
    group_id = (await world.create(owner)).group_id
    world.identity.down = True
    with fails("UNAVAILABLE"):
        await world.get(owner, group_id)
    world.identity.down = False
    world.identity.people[owner].status = i.ACCOUNT_STATUS_SUSPENDED
    with fails("PERMISSION_DENIED", "ACCOUNT_NOT_ACTIVE"):
        await world.get(owner, group_id)
    await mark(world, group_id, suspend_time=func.now())
    with fails("FAILED_PRECONDITION", "GROUP_NOT_ACTIVE"):
        await world.get(owner, group_id)
