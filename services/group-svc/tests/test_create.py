"""CU-033: create a group with its owner; pending and active size."""
from __future__ import annotations

import uuid

import pytest
from sqlalchemy import create_engine, func, select, text

from circleup.group.v1 import group_pb2 as g
from circleup.identity.v1 import identity_pb2 as i
from group_svc.models import Group, Membership


async def region_of(world, group):
    async with world.sessions() as session:
        return await session.scalar(select(Group.region).where(Group.group_id == uuid.UUID(group.group_id)))


async def test_creator_becomes_owner_of_a_pending_group(world):
    owner = world.person(region="IN")
    group = await world.create(owner, name="  Goa trip ", description=" Beach\nand sun ")
    assert (group.name, group.description, group.owner_account_id) == ("Goa trip", "Beach\nand sun", owner)
    assert (group.status, group.member_count, group.version) == (g.GROUP_STATUS_PENDING, 1, 1)
    assert group.region == "" and group.organization_id == "", "members never see the region"
    assert group.create_time.seconds and await region_of(world, group) == "IN"


async def test_minimum_size_of_one_is_active_at_once(world):
    world.rules.rules.group_minimum_size = 1
    assert (await world.create(world.person())).status == g.GROUP_STATUS_ACTIVE


async def test_organization_and_region_come_from_identity(world, fails):
    owner = world.person(region="IN", organizations={"org-1": ("SG", i.ORGANIZATION_ROLE_MEMBER)})
    group = await world.create(owner, organization_id="org-1")
    assert group.organization_id == "org-1" and await region_of(world, group) == "SG"
    with fails("PERMISSION_DENIED"):
        await world.create(owner, organization_id="org-2")
    with fails("FAILED_PRECONDITION", "REGION_UNKNOWN"):
        await world.create(world.person(region=""))


@pytest.mark.parametrize(("person", "code", "reason"), [
    ({"age": 17}, "PERMISSION_DENIED", "AGE_NOT_ELIGIBLE"),
    ({"status": i.ACCOUNT_STATUS_SUSPENDED}, "PERMISSION_DENIED", "ACCOUNT_NOT_ACTIVE"),
    ({"verified": False}, "FAILED_PRECONDITION", "CONTACT_NOT_VERIFIED")])
async def test_ineligible_people_cannot_create(world, fails, person, code, reason):
    account_id = world.person(**person)
    with fails(code, reason):
        await world.create(account_id)
    async with world.sessions() as session:
        assert await session.scalar(select(func.count()).where(Membership.account_id == account_id)) == 0


@pytest.mark.parametrize("values", [{"name": ""}, {"name": "  "}, {"name": "x" * 101}, {"name": "a\x00b"}, {"name": "a\nb"},
                                    {"description": "x" * 1001}, {"description": "a\x00b"}])
async def test_bad_text_is_refused(world, fails, values):
    with fails("INVALID_ARGUMENT"):
        await world.create(world.person(), **values)


async def test_outage_unknown_account_and_missing_actor_are_refused(world, fails):
    with fails("UNAUTHENTICATED"):
        await world.create(None)
    with fails("PERMISSION_DENIED", "ACCOUNT_NOT_ACTIVE"):
        await world.create("nobody")
    world.identity.down = True
    with fails("UNAVAILABLE"):
        await world.create(world.person())


async def test_group_and_owner_are_created_together_or_not_at_all(world, fails, database):
    """The membership insert fails after the group insert succeeded: nothing may stay behind."""
    owner, name = world.person(), f"g-{uuid.uuid4()}"
    migrator = create_engine(database.migrator.url)
    with migrator.begin() as connection:
        connection.execute(text(f"ALTER TABLE memberships ADD CONSTRAINT planted CHECK (account_id <> '{owner}')"))
    try:
        with fails("INTERNAL"):
            await world.create(owner, name=name)
    finally:
        with migrator.begin() as connection:
            connection.execute(text("ALTER TABLE memberships DROP CONSTRAINT planted"))
        migrator.dispose()
    async with world.sessions() as session:
        assert await session.scalar(select(func.count()).where(Group.name == name)) == 0


async def test_age_rule_that_changes_during_the_check_is_applied(world, fails):
    async def tighten():
        world.rules.rules.join_minimum_age = 40

    world.identity.meanwhile = tighten
    with fails("PERMISSION_DENIED", "AGE_NOT_ELIGIBLE"):
        await world.create(world.person(age=30))
