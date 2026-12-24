"""CU-059: every kind of rule composed from its scopes, as a member reads it and as ``Authorize`` returns it."""
from __future__ import annotations

import uuid

import pytest

from circleup.common.v1 import actions_pb2
from circleup.group.v1 import group_pb2 as g
from circleup.identity.v1 import identity_pb2 as i
from group_svc import rule_store


async def publish(world, scope, scope_id, **values):
    async with world.sessions.begin() as session:
        return await rule_store.add(session, scope, scope_id, values, reason="test", author_account_id=uuid.uuid4(),
                                    region="IN" if scope == "ORGANIZATION" else None)


async def rules_of(world, account_id, group_id) -> g.GetEffectiveRulesResponse:
    return await world.call(account_id, "GetEffectiveRules", g.GetEffectiveRulesRequest(group_id=group_id))


async def group_in(world, organization_id) -> tuple[str, str]:
    owner = world.person(organizations={organization_id: ("IN", i.ORGANIZATION_ROLE_MEMBER)})
    return owner, (await world.create(owner, organization_id=organization_id)).group_id


# Field, then the values of GLOBAL, REGION and ORGANIZATION, and the one that applies. None is not set.
CASES = [
    ("join_minimum_age", 18, 21, 25, 25), ("join_minimum_age", 18, 25, 21, 25), ("join_minimum_age", 30, None, None, 30),
    ("join_maximum_age", None, 60, None, 60), ("join_maximum_age", 70, 50, 60, 50), ("join_maximum_age", None, None, 40, 40),
    ("registration_minimum_age", 18, None, 19, 19), ("registration_maximum_age", 90, None, 80, 80),
    ("group_minimum_size", 2, 4, 3, 4), ("group_maximum_size", 20, 30, 10, 10), ("group_maximum_size", 20, 30, None, 20),
    ("maximum_image_bytes", 10_000_000, None, 5_000_000, 5_000_000),
    ("maximum_image_bytes", 10_000_000, 20_000_000, None, 10_000_000),
    ("group_storage_bytes", 10**9, 5 * 10**8, 2 * 10**9, 5 * 10**8),
    ("maximum_call_participants", 8, 6, 12, 6), ("maximum_call_duration_seconds", 3600, 7200, 600, 600),
    *((f"{feature}_enabled", *values) for feature in ("location", "images", "expenses", "calls", "events") for values in (
        (True, None, None, True), (True, True, True, True), (True, False, True, False), (True, None, False, False),
        (False, True, True, False))),
]


@pytest.mark.parametrize(("name", "outer", "region", "organization", "expected"), CASES)
def test_the_strictest_scope_decides(name, outer, region, organization, expected):
    sets = [{name: value} if value is not None else {} for value in (outer, region, organization)]
    assert getattr(rule_store.combine(sets), name) == expected


async def test_members_get_the_composed_rules_at_once(governed, fails):
    owner, group_id = await group_in(governed, "org-effective")
    first = await rules_of(governed, owner, group_id)
    assert (first.rules_revision, first.rules.maximum_call_participants, first.rules.group_storage_bytes) == (1, 8, 10**9)
    assert not first.rules.HasField("join_maximum_age"), "no maximum means unbounded"
    await publish(governed, "REGION", "IN", maximum_call_participants=6, group_storage_bytes=500, events_enabled=False)
    last = await publish(governed, "ORGANIZATION", "org-effective", maximum_call_participants=7, maximum_image_bytes=400,
                         accepted_image_types=["PNG"])
    await publish(governed, "ORGANIZATION", "org-other", maximum_call_participants=2)
    now = await rules_of(governed, owner, group_id)
    rules = now.rules
    assert (now.rules_revision, rules.maximum_call_participants, rules.group_storage_bytes, rules.maximum_image_bytes) == (
        last.revision, 6, 500, 400)
    assert not rules.events_enabled and rules.calls_enabled and list(rules.accepted_image_types) == [g.IMAGE_TYPE_PNG]
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await rules_of(governed, governed.person(), group_id)


async def test_authorize_returns_the_same_rules(governed):
    owner, group_id = await group_in(governed, "org-same")
    await publish(governed, "ORGANIZATION", "org-same", maximum_call_duration_seconds=60, group_maximum_size=5)
    reply = await governed.call(None, "Authorize", g.AuthorizeRequest(
        account_id=owner, group_id=group_id, action=actions_pb2.ACTION_GROUP_VIEW))
    shown = await rules_of(governed, owner, group_id)
    assert (reply.rules, reply.rules_revision) == (shown.rules, shown.rules_revision)
    assert reply.rules.maximum_call_duration_seconds == 60
