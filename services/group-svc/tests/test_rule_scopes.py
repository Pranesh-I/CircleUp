"""CU-066: every combination of scopes through the API, stale revisions, and refusals across organizations.

Single fields are in test_effective_rules.py, contradictions in test_rule_publishing.py.
"""
from __future__ import annotations

import uuid
from itertools import product

import pytest
from test_admin_rules import GLOBAL, ORGANIZATION, OUTSIDE, REGION, active, admin_of, create, entries, history, new_organization
from test_effective_rules import rules_of
from test_invitations import outcomes
from test_moderation import detail, get, group_in, groups, listed, reinstate, reported, resolve, review, suspend
from test_rule_publishing import complete, counts

from circleup.group.v1 import group_pb2 as g

#: What each scope publishes. No scope is the strictest in everything.
SETS = {
    GLOBAL: {"join_minimum_age": 18, "group_maximum_size": 12, "maximum_call_participants": 5, "group_storage_bytes": 900},
    REGION: {"join_minimum_age": 25, "group_maximum_size": 15, "calls_enabled": False, "group_storage_bytes": 700,
             "accepted_image_types": ["IMAGE_TYPE_JPEG", "IMAGE_TYPE_PNG"]},
    ORGANIZATION: {"join_minimum_age": 30, "group_maximum_size": 9, "maximum_call_participants": 6, "calls_enabled": True,
                   "events_enabled": False, "join_maximum_age": 60,
                   "accepted_image_types": ["IMAGE_TYPE_PNG", "IMAGE_TYPE_WEBP"]},
}


def expected(scopes) -> g.RuleSet:
    """The composition rule written out a second time: highest minimum, lowest maximum, every scope must allow."""
    rules, sets = complete(**SETS[GLOBAL]), [SETS[s] for s in scopes if s != GLOBAL]
    for name in ("join_minimum_age", "group_maximum_size", "maximum_call_participants", "group_storage_bytes"):
        pick = max if name.endswith("minimum_age") else min
        setattr(rules, name, pick([getattr(rules, name), *(s[name] for s in sets if name in s)]))
    for name in ("calls_enabled", "events_enabled"):
        setattr(rules, name, all(s.get(name, True) for s in sets))
    for one in sets:
        if "join_maximum_age" in one:
            rules.join_maximum_age = one["join_maximum_age"]
        if "accepted_image_types" in one:
            left = [t for t in rules.accepted_image_types if g.ImageType.Name(t) in one["accepted_image_types"]]
            del rules.accepted_image_types[:]
            rules.accepted_image_types.extend(left)
    return rules


@pytest.mark.parametrize(("region", "organization"), product([False, True], repeat=2))
async def test_every_combination_of_scopes_decides_for_a_member(governed, fails, region, organization):
    mine = new_organization()
    platform, admin = governed.person(platform_admin=True), admin_of(governed, mine)
    group_id, owner, _ = await group_in(governed, mine)
    outside, stranger, _ = await group_in(governed)
    link = await governed.invite(owner, group_id)
    scopes = [GLOBAL]
    await create(governed, platform, GLOBAL, rules=complete(**SETS[GLOBAL]))
    if region:
        scopes.append(REGION)
        await create(governed, platform, REGION, "IN", **SETS[REGION])
    if organization:
        scopes.append(ORGANIZATION)
        await create(governed, admin, ORGANIZATION, mine, **SETS[ORGANIZATION])
    want = expected(scopes)
    assert (await rules_of(governed, owner, group_id)).rules == want
    assert (await active(governed, admin, ORGANIZATION, mine)).effective == want
    assert (await rules_of(governed, stranger, outside)).rules == expected([s for s in scopes if s != ORGANIZATION]), (
        "an organization's rules stay inside it")
    with fails("PERMISSION_DENIED", "AGE_NOT_ELIGIBLE"):
        await governed.accept(governed.person(age=want.join_minimum_age - 1), link)
    assert (await governed.accept(governed.person(age=want.join_minimum_age), link)).member_count == 3


async def test_a_stale_revision_changes_nothing_in_any_scope(governed, fails):
    mine = new_organization()
    platform, admin = governed.person(platform_admin=True), admin_of(governed, mine)
    for actor, scope, scope_id in ((platform, GLOBAL, ""), (platform, REGION, "IN"), (admin, ORGANIZATION, mine)):
        async def put(size, expected, actor=actor, scope=scope, scope_id=scope_id):
            rules = complete(group_maximum_size=size) if scope == GLOBAL else g.RuleSet(group_maximum_size=size)
            return await create(governed, actor, scope, scope_id, rules=rules, expected=expected)

        read = (await active(governed, actor, scope, scope_id)).active.revision
        first = (await put(15, read)).revision
        before = await counts(governed)
        for stale in (read, first.revision + 1, first.revision - 1):
            with fails("ABORTED", "STALE_VERSION"):
                await put(3, stale)
        assert await counts(governed) == before
        assert (await active(governed, actor, scope, scope_id)).active == first
        assert await outcomes(*(put(n, first.revision) for n in range(10, 14))) == [""] + ["STALE_VERSION"] * 3
        assert [r.revision for r in (await history(governed, actor, scope, scope_id, page_size=2)).revisions][1] == first.revision


async def test_a_revision_number_of_another_scope_is_stale(governed, fails):
    mine, second = new_organization(), new_organization()
    admin = admin_of(governed, mine, second)
    number = (await create(governed, admin, ORGANIZATION, mine, group_maximum_size=9)).revision.revision
    for expected_revision in (number, 1):
        with fails("ABORTED", "STALE_VERSION"):
            await create(governed, admin, ORGANIZATION, second, expected=expected_revision, group_maximum_size=8)


async def test_an_administrator_reaches_nothing_of_another_organization(governed, fails):
    mine, other = new_organization(), new_organization()
    admin, theirs = admin_of(governed, mine), admin_of(governed, other)
    made = await reported(governed, other)
    await create(governed, theirs, ORGANIZATION, other, group_maximum_size=9)
    before = await counts(governed)
    unknown = str(uuid.uuid4())
    for call in (
            lambda o, r, t: active(governed, admin, ORGANIZATION, o), lambda o, r, t: history(governed, admin, ORGANIZATION, o),
            lambda o, r, t: create(governed, admin, ORGANIZATION, o, expected=0, group_maximum_size=5),
            lambda o, r, t: entries(governed, admin, organization_id=o),
            lambda o, r, t: listed(governed, admin, organization_id=o),
            lambda o, r, t: groups(governed, admin, organization_id=o), lambda o, r, t: get(governed, admin, r),
            lambda o, r, t: review(governed, admin, r), lambda o, r, t: resolve(governed, admin, r),
            lambda o, r, t: detail(governed, admin, t), lambda o, r, t: suspend(governed, admin, t),
            lambda o, r, t: reinstate(governed, admin, t)):
        for target in ((other, made.report_id, made.group_id), (unknown, unknown, unknown)):
            with fails(OUTSIDE):  # the same answer for theirs and for what does not exist
                await call(*target)
    assert await counts(governed) == before and await get(governed, theirs, made.report_id) == made
    assert not (await listed(governed, admin)).reports and not (await groups(governed, admin)).groups
    assert not (await entries(governed, admin)).entries
