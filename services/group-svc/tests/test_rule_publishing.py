"""CU-060: refusing contradictions and stale versions, and committing revision, audit entry and event together."""
from __future__ import annotations

import asyncio
import uuid

import pytest
from sqlalchemy import delete, func, select, text, update
from sqlalchemy.exc import DBAPIError

from circleup.common.v1 import events_pb2
from circleup.group.v1 import group_pb2 as g
from circleup_grpc import ServiceError
from group_svc import rule_store
from group_svc.models import AuditEntry, RuleRevision, messaging
from group_svc.rule_publishing import publish

AUTHOR = str(uuid.uuid4())


def complete(**changes) -> g.RuleSet:
    """The approved defaults with changes. None leaves a rule out."""
    values = {"registration_minimum_age": 18, "join_minimum_age": 18, "group_minimum_size": 2, "group_maximum_size": 20,
              "location_enabled": True, "images_enabled": True, "expenses_enabled": True, "calls_enabled": True,
              "events_enabled": True, "accepted_image_types": ["IMAGE_TYPE_JPEG", "IMAGE_TYPE_PNG", "IMAGE_TYPE_WEBP"],
              "maximum_image_bytes": 10_000_000, "group_storage_bytes": 10**9, "maximum_call_participants": 8,
              "maximum_call_duration_seconds": 3600} | changes
    return g.RuleSet(**{k: v for k, v in values.items() if v is not None})


async def current(world, scope, scope_id="") -> int:
    async with world.sessions() as session:
        found = await rule_store.current(session, scope, scope_id)
        return found.revision if found else 0


async def put(world, scope, scope_id="", rules=None, *, expected=None, region="IN", reason="because", **values) -> RuleRevision:
    expected = await current(world, scope, scope_id) if expected is None else expected
    async with world.sessions.begin() as session:
        return await publish(session, scope, scope_id, rules or g.RuleSet(**values), expected_revision=expected, reason=reason,
                             author=AUTHOR, region=region if scope == "ORGANIZATION" else None)


async def counts(world) -> tuple[int, int, int]:
    async with world.sessions() as session:
        return tuple([await session.scalar(select(func.count()).select_from(t)) for t in (
            RuleRevision, AuditEntry, messaging.outbox)])


async def refused(world, reason, *args, **kwargs):
    before = await counts(world), await current(world, args[0], args[1] if len(args) > 1 else "")
    with pytest.raises(ServiceError) as info:
        await put(world, *args, **kwargs)
    assert info.value.reason == reason
    assert (await counts(world), await current(world, args[0], args[1] if len(args) > 1 else "")) == before


async def reasons(*calls) -> list[str]:
    """Run at the same time. "" for a success, else the reason."""
    results = await asyncio.gather(*calls, return_exceptions=True)
    assert all(not isinstance(r, BaseException) or isinstance(r, ServiceError) for r in results), results
    return sorted(r.reason if isinstance(r, ServiceError) else "" for r in results)


async def test_revision_audit_entry_and_event_commit_together(governed):
    before = await counts(governed)
    revision = await put(governed, "ORGANIZATION", "org-a", join_minimum_age=21, reason="adults only")
    assert await counts(governed) == tuple(n + 1 for n in before)
    async with governed.sessions() as session:
        entry = (await session.scalars(select(AuditEntry).where(AuditEntry.target_id == str(revision.revision_id)))).one()
        body = await session.scalar(select(messaging.outbox.c.body).order_by(messaging.outbox.c.create_time.desc()).limit(1))
    assert (entry.operation, entry.actor_account_id, entry.reason, entry.organization_ids, entry.producer) == (
        "RULES_PUBLISHED", AUTHOR, "adults only", ["org-a"], "group-svc")
    event = events_pb2.DomainEvent.FromString(body)
    assert (event.rules_changed.rules_revision, event.producer) == (revision.revision, "group-svc")


@pytest.mark.parametrize("broken", ["group_svc.audit.record", "group_svc.models.messaging.publish"])
async def test_without_audit_entry_or_event_nothing_is_published(governed, monkeypatch, broken):
    async def fail(*_, **__):
        raise RuntimeError("full")

    before = await counts(governed), await current(governed, "REGION", "IN")
    monkeypatch.setattr(broken, fail)
    with pytest.raises(RuntimeError):
        await put(governed, "REGION", "IN", group_maximum_size=5)
    monkeypatch.undo()
    assert (await counts(governed), await current(governed, "REGION", "IN")) == before


async def test_a_stale_version_is_refused(governed):
    first = await put(governed, "REGION", "IN", expected=0, group_maximum_size=10)
    second = await put(governed, "REGION", "IN", expected=first.revision, group_maximum_size=9)
    for stale in (0, first.revision, second.revision + 1, -1):
        await refused(governed, "STALE_VERSION", "REGION", "IN", expected=stale, group_maximum_size=8)
    await refused(governed, "STALE_VERSION", "GLOBAL", "", complete(), expected=0)


async def test_of_simultaneous_editors_one_wins(governed):
    expected = (await put(governed, "REGION", "IN", group_maximum_size=10)).revision
    edits = [put(governed, "REGION", "IN", expected=expected, group_maximum_size=size) for size in range(5, 10)]
    assert await reasons(*edits) == [""] + ["STALE_VERSION"] * 4


async def test_two_scopes_cannot_contradict_each_other_at_the_same_moment(governed):
    for number in range(4):
        organization = f"org-race-{number}"
        assert await reasons(put(governed, "REGION", "IN", join_maximum_age=30),
                             put(governed, "ORGANIZATION", organization, join_minimum_age=40)) == ["", "CONTRADICTORY_RULES"]
        for scope, scope_id in (("REGION", "IN"), ("ORGANIZATION", organization)):  # without ages again
            await put(governed, scope, scope_id, group_maximum_size=20)


@pytest.mark.parametrize("pair", ["registration_{}_age", "join_{}_age", "group_{}_size"])
async def test_contradictions_are_refused_in_and_across_scopes(governed, pair):
    low, high = pair.format("minimum"), pair.format("maximum")
    # Inside one revision, and against a wider and a narrower scope.
    for scope, scope_id in (("REGION", "IN"), ("ORGANIZATION", "org-c")):
        await refused(governed, "CONTRADICTORY_RULES", scope, scope_id, **{low: 30, high: 20})
    await refused(governed, "CONTRADICTORY_RULES", "GLOBAL", "", complete(**{low: 30, high: 20}))
    await put(governed, "REGION", "IN", **{high: 19})
    await refused(governed, "CONTRADICTORY_RULES", "ORGANIZATION", "org-c", **{low: 20})
    await put(governed, "ORGANIZATION", "org-us", region="US", **{low: 20})  # the maximum of another region does not apply
    await refused(governed, "CONTRADICTORY_RULES", "REGION", "US", **{high: 19})
    await refused(governed, "CONTRADICTORY_RULES", "GLOBAL", "", complete(**{high: 19}))
    await refused(governed, "CONTRADICTORY_RULES", "GLOBAL", "", complete(**{low: 20, high: 50}))


async def test_nobody_lowers_the_minimum_age_of_a_wider_scope(governed):
    await put(governed, "GLOBAL", "", complete(join_minimum_age=21, registration_minimum_age=21))
    for name in ("join_minimum_age", "registration_minimum_age"):
        for scope, scope_id in (("REGION", "IN"), ("ORGANIZATION", "org-d")):
            await refused(governed, "CONTRADICTORY_RULES", scope, scope_id, **{name: 20})
    await put(governed, "REGION", "IN", join_minimum_age=25)
    await refused(governed, "CONTRADICTORY_RULES", "ORGANIZATION", "org-d", join_minimum_age=24)
    await put(governed, "ORGANIZATION", "org-d", join_minimum_age=25)
    await put(governed, "REGION", "IN", join_minimum_age=30)  # a wider scope may become stricter later
    async with governed.sessions() as session:
        assert (await rule_store.compose(session, "IN", ["org-d"])).rules.join_minimum_age == 30


@pytest.mark.parametrize(("scope", "rules"), [
    ("GLOBAL", complete(join_minimum_age=17)), ("REGION", g.RuleSet(registration_minimum_age=0)),
    ("REGION", g.RuleSet(join_maximum_age=17)), ("REGION", g.RuleSet(group_minimum_size=1)),
    ("REGION", g.RuleSet(maximum_image_bytes=0)), ("REGION", g.RuleSet(group_storage_bytes=-1)),
    ("REGION", g.RuleSet(maximum_call_participants=1)), ("REGION", g.RuleSet(maximum_call_duration_seconds=0)),
    ("REGION", g.RuleSet(accepted_image_types=[0])), ("REGION", g.RuleSet(accepted_image_types=[9])),
    ("GLOBAL", complete(calls_enabled=None)), ("GLOBAL", complete(accepted_image_types=None)),
    ("GLOBAL", complete(group_maximum_size=None))])
async def test_unusable_rules_are_refused(governed, scope, rules):
    await refused(governed, "INVALID_ARGUMENT", scope, "" if scope == "GLOBAL" else "IN", rules)


async def test_the_next_decision_uses_the_new_rules(governed, fails):
    group_id, (olga, _) = await governed.group_of(2)
    token = await governed.invite(olga, group_id)
    await put(governed, "REGION", "IN", group_minimum_size=3)
    assert (await governed.get(olga, group_id)).status == g.GROUP_STATUS_RESTRICTED
    await put(governed, "REGION", "IN", group_maximum_size=2)
    with fails("RESOURCE_EXHAUSTED", "GROUP_FULL"):
        await governed.accept(governed.person(), token)
    await put(governed, "REGION", "IN", join_minimum_age=40)
    with fails("PERMISSION_DENIED", "AGE_NOT_ELIGIBLE"):
        await governed.accept(governed.person(), token)
    await put(governed, "REGION", "IN", calls_enabled=True)
    await governed.accept(governed.person(), token)


@pytest.mark.parametrize("statement", [update(AuditEntry).values(reason="changed"), delete(AuditEntry),
                                       text("TRUNCATE group_svc.audit_entries")])
async def test_audit_entries_cannot_be_changed(governed, statement):
    await put(governed, "REGION", "IN", group_maximum_size=5)
    with pytest.raises(DBAPIError, match="immutable|permission denied"):
        async with governed.sessions.begin() as session:
            await session.execute(statement)
