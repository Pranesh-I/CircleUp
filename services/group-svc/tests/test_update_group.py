"""CU-121: the owner changes the name, the description and the colour of a group."""
from __future__ import annotations

import uuid

import pytest
from test_invitations import outcomes
from test_ownership import close, transfer

from circleup.group.v1 import group_pb2 as g
from circleup.identity.v1 import identity_pb2 as i
from group_svc.policy import own_colour

#: The same list is a test of the web app.
VECTORS = [
    ("00000000-0000-4000-8000-000000000000", "orange"),
    ("3c6ef362-0000-4000-8000-3c6ef3620002", "yellow"),
    ("daa66d13-0000-4000-8000-daa66d130003", "violet"),
    ("78dde6c4-0000-4000-8000-78dde6c40004", "lime"),
    ("17156075-0000-4000-8000-171560750005", "teal"),
    ("538453d7-0000-4000-8000-538453d70007", "green"),
    ("f1bbcd88-0000-4000-8000-f1bbcd880008", "pink"),
    ("fa8cfb85-0000-4000-8000-fa8cfb850021", "blue"),
    ("36fbeee7-0000-4000-8000-36fbeee70023", "red"),
]


async def change(world, actor, group_id, version, **values) -> g.Group:
    return (await world.call(actor, "UpdateGroup", g.UpdateGroupRequest(
        group_id=group_id, expected_version=version, **values))).group


@pytest.mark.parametrize(("group_id", "colour"), VECTORS)
def test_every_app_gives_a_group_the_same_colour(group_id, colour):
    assert g.GroupColour.Name(own_colour(uuid.UUID(group_id))) == f"GROUP_COLOUR_{colour.upper()}"


async def test_the_owner_changes_everything_and_each_member_sees_it(world):
    group_id, (owner, member) = await world.group_of(2, name="Trip", description="Old")
    before = await world.get(member, group_id)
    assert before.colour == own_colour(uuid.UUID(group_id)), "nobody has chosen one yet"
    chosen = g.GROUP_COLOUR_LIME if before.colour != g.GROUP_COLOUR_LIME else g.GROUP_COLOUR_BLUE
    changed = await change(world, owner, group_id, before.version, name="  Goa trip ", description=" Beach ", colour=chosen)
    assert (changed.name, changed.description, changed.colour) == ("Goa trip", "Beach", chosen)
    assert changed.version == before.version + 1
    assert await world.get(member, group_id) == changed
    listed = await world.call(member, "ListMyGroups", g.ListMyGroupsRequest())
    assert [x.colour for x in listed.groups] == [chosen]


async def test_only_what_is_sent_changes_and_a_repeated_request_changes_nothing(world):
    group_id, (owner,) = await world.group_of(1, name="Trip", description="Old")
    first = await change(world, owner, group_id, 1, colour=g.GROUP_COLOUR_RED)
    assert (first.name, first.description, first.version) == ("Trip", "Old", 2)
    assert await change(world, owner, group_id, 1, colour=g.GROUP_COLOUR_RED) == first
    assert await change(world, owner, group_id, 0) == first
    emptied = await change(world, owner, group_id, 2, description="")
    assert (emptied.description, emptied.colour) == ("", g.GROUP_COLOUR_RED)


async def test_a_change_on_top_of_another_one_is_refused(world, fails):
    group_id, (owner,) = await world.group_of(1)
    results = await outcomes(*(change(world, owner, group_id, 1, name=f"Trip {n}") for n in range(4)))
    assert sorted(results) == [""] + ["STALE_VERSION"] * 3
    assert (await world.get(owner, group_id)).version == 2
    with fails("ABORTED", "STALE_VERSION"):
        await change(world, owner, group_id, 1, name="Late")


@pytest.mark.parametrize("values", [{"name": " "}, {"name": "x" * 101}, {"name": "a\nb"}, {"description": "x" * 1001},
                                    {"description": "a\x00b"}, {"colour": g.GROUP_COLOUR_UNSPECIFIED}, {"colour": 10}])
async def test_bad_values_change_nothing(world, fails, values):
    group_id, (owner,) = await world.group_of(1, name="Trip")
    with fails("INVALID_ARGUMENT"):
        await change(world, owner, group_id, 1, **({"name": "New"} | values))
    assert (await world.get(owner, group_id)).version == 1


async def test_nobody_but_the_owner(world, fails):
    group_id, (owner, member, former) = await world.group_of(3)
    await world.remove(owner, group_id, former)
    version = (await world.get(owner, group_id)).version
    with fails("PERMISSION_DENIED"):
        await change(world, member, group_id, version, name="Mine")
    for outsider in (former, world.person()):
        with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
            await change(world, outsider, group_id, version, name="Mine")
    with fails("UNAUTHENTICATED"):
        await change(world, None, group_id, version, name="Mine")
    handed_over = await transfer(world, owner, group_id, member)
    with fails("PERMISSION_DENIED"):
        await change(world, owner, group_id, handed_over.version, name="Still mine")
    assert (await change(world, member, group_id, handed_over.version, name="Now mine")).name == "Now mine"


async def test_not_in_a_closed_group_and_not_for_a_suspended_owner(world, fails):
    group_id, (owner,) = await world.group_of(1)
    world.identity.people[owner].status = i.ACCOUNT_STATUS_SUSPENDED
    with fails("PERMISSION_DENIED", "ACCOUNT_NOT_ACTIVE"):
        await change(world, owner, group_id, 1, name="New")
    world.identity.people[owner].status = i.ACCOUNT_STATUS_ACTIVE
    await close(world, owner, group_id)
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await change(world, owner, group_id, 2, name="New")
