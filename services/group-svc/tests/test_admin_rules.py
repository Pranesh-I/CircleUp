"""CU-061: who edits and reads which rules and audit entries."""
from __future__ import annotations

import uuid

import pytest
from test_rule_publishing import complete, counts

from circleup.common.v1 import audit_pb2, events_pb2
from circleup.group.v1 import group_pb2 as g
from circleup.identity.v1 import identity_pb2 as i
from circleup_events import Consumer
from circleup_events.contract import EVENT_TYPES
from group_svc import audit
from group_svc.models import messaging

GLOBAL, REGION, ORGANIZATION = g.RULE_SCOPE_GLOBAL, g.RULE_SCOPE_REGION, g.RULE_SCOPE_ORGANIZATION
OUTSIDE = "PERMISSION_DENIED"


def new_organization() -> str:
    return str(uuid.uuid4())


def admin_of(world, *organizations, region="IN", **values) -> str:
    return world.person(organizations={o: (region, i.ORGANIZATION_ROLE_ADMIN) for o in organizations}, **values)


async def active(world, actor, scope, scope_id="") -> g.GetActiveRulesResponse:
    return await world.call(actor, "GetActiveRules", g.GetActiveRulesRequest(scope=scope, scope_id=scope_id))


async def history(world, actor, scope, scope_id="", **page) -> g.ListRuleRevisionsResponse:
    return await world.call(actor, "ListRuleRevisions", g.ListRuleRevisionsRequest(scope=scope, scope_id=scope_id, **page))


async def create(world, actor, scope, scope_id="", *, reason="because", expected=None, rules=None,
                 **values) -> g.CreateRuleRevisionResponse:
    if expected is None:
        platform = world.person(platform_admin=True)
        expected = (await active(world, platform, scope, scope_id)).active.revision
    return await world.call(actor, "CreateRuleRevision", g.CreateRuleRevisionRequest(
        scope=scope, scope_id=scope_id, rules=rules or g.RuleSet(**values), expected_revision=expected, reason=reason))


async def entries(world, actor, **values) -> g.ListAuditEntriesResponse:
    return await world.call(actor, "ListAuditEntries", g.ListAuditEntriesRequest(**values))


async def deliver(world, event_id=None, producer="media-svc", **values) -> str:
    """An action in another service, delivered as the broker would."""
    event = events_pb2.DomainEvent(event_id=event_id or str(uuid.uuid4()), producer=producer,
                                   audit_recorded=events_pb2.AuditRecorded(**values))
    event.occur_time.GetCurrentTime()
    consumer = Consumer(messaging, world.sessions, audit.EVENT_HANDLERS, retry_seconds=0.001)
    assert await consumer.process(EVENT_TYPES["audit_recorded"], event.SerializeToString(), producer)
    return event.event_id


async def test_who_edits_and_reads_each_scope(governed, fails):
    mine, other = new_organization(), new_organization()
    people = {
        "platform": governed.person(platform_admin=True), "admin": admin_of(governed, mine),
        "foreign": admin_of(governed, other),
        "member": governed.person(organizations={mine: ("IN", i.ORGANIZATION_ROLE_MEMBER)}), "nobody": governed.person(),
        "both": admin_of(governed, mine, platform_admin=True)}
    edits = {GLOBAL: {"platform", "both"}, REGION: {"platform", "both"}, ORGANIZATION: {"admin", "both"}}
    reads = {GLOBAL: {"platform", "both"}, REGION: {"platform", "both"}, ORGANIZATION: {"admin", "platform", "both"}}
    ids = {GLOBAL: "", REGION: "IN", ORGANIZATION: mine}
    for scope, scope_id in ids.items():
        rules = complete() if scope == GLOBAL else g.RuleSet(group_maximum_size=15)
        for name, person in people.items():
            before = await counts(governed)
            if name in edits[scope]:
                reply = await create(governed, person, scope, scope_id, rules=rules)
                made = reply.revision
                assert (made.author_account_id, made.scope, made.scope_id) == (person, scope, scope_id)
            else:
                with fails(OUTSIDE):
                    await create(governed, person, scope, scope_id, rules=rules)
                assert await counts(governed) == before
            for read in (active, history):
                if name in reads[scope]:
                    await read(governed, person, scope, scope_id)
                else:
                    with fails(OUTSIDE):
                        await read(governed, person, scope, scope_id)


async def test_a_suspended_administrator_and_a_missing_identity_are_refused(governed, fails):
    organization = new_organization()
    suspended = admin_of(governed, organization, platform_admin=True, status=i.ACCOUNT_STATUS_SUSPENDED)
    admin = admin_of(governed, organization)
    calls = [lambda a: create(governed, a, ORGANIZATION, organization, expected=0, group_maximum_size=5),
             lambda a: active(governed, a, ORGANIZATION, organization), lambda a: entries(governed, a)]
    for call in calls:
        with fails("PERMISSION_DENIED", "ACCOUNT_NOT_ACTIVE"):
            await call(suspended)
    governed.identity.down = True
    for call in calls:
        with fails("UNAVAILABLE"):
            await call(admin)


async def test_the_request_is_checked(governed, fails):
    platform = governed.person(platform_admin=True)
    for scope, scope_id in ((0, ""), (9, ""), (GLOBAL, "IN"), (REGION, ""), (REGION, "india"), (ORGANIZATION, ""),
                            (ORGANIZATION, "a\0")):
        with fails("INVALID_ARGUMENT"):
            await active(governed, platform, scope, scope_id)
    for reason in ("", "   ", "x" * 501, "two\nlines"):
        with fails("INVALID_ARGUMENT"):
            await create(governed, platform, REGION, "IN", expected=0, reason=reason, group_maximum_size=5)
    with fails("ABORTED", "STALE_VERSION"):
        await create(governed, platform, REGION, "IN", expected=1, group_maximum_size=5)
    with fails("FAILED_PRECONDITION", "CONTRADICTORY_RULES"):
        await create(governed, platform, REGION, "IN", group_minimum_size=21)


async def test_active_rules_show_the_own_and_the_composed_rules(governed):
    organization = new_organization()
    platform, admin = governed.person(platform_admin=True), admin_of(governed, organization)
    empty = await active(governed, admin, ORGANIZATION, organization)
    assert not empty.HasField("active") and empty.effective.group_maximum_size == 20
    await create(governed, platform, REGION, "IN", group_maximum_size=9, calls_enabled=False)
    created = await create(governed, admin, ORGANIZATION, organization, group_maximum_size=12, maximum_call_participants=3)
    shown = await active(governed, admin, ORGANIZATION, organization)
    assert shown.active == created.revision and shown.effective == created.effective
    assert (shown.active.rules.group_maximum_size, shown.effective.group_maximum_size) == (12, 9)
    assert not shown.effective.calls_enabled and shown.effective.maximum_call_participants == 3
    assert (await active(governed, platform, ORGANIZATION, organization)).effective == shown.effective
    assert (await active(governed, platform, GLOBAL)).effective.group_maximum_size == 20


async def test_the_history_is_complete_and_paged(governed):
    organization = new_organization()
    admin = admin_of(governed, organization)
    made = [(await create(governed, admin, ORGANIZATION, organization, reason=f"r{n}", group_maximum_size=n)).revision
            for n in range(5, 10)]
    first = await history(governed, admin, ORGANIZATION, organization, page_size=3)
    rest = await history(governed, admin, ORGANIZATION, organization, page_size=3, page_token=first.next_page_token)
    assert [*first.revisions, *rest.revisions] == made[::-1] and rest.next_page_token == ""


# --- the audit log ---

async def test_entries_are_visible_only_in_scope(governed, fails):
    mine, other, target = new_organization(), new_organization(), str(uuid.uuid4())
    platform = governed.person(platform_admin=True)
    admin, foreign = admin_of(governed, mine), admin_of(governed, other)
    values = {"actor_account_id": "a", "target_id": target}
    shared = await deliver(governed, producer="identity-svc", operation="AUDIT_OPERATION_ACCOUNT_SUSPENDED",
                           organization_ids=[mine, other], reason="spam", **values)
    only_mine = await deliver(governed, operation="AUDIT_OPERATION_REPORTED_PHOTO_VIEWED", organization_ids=[mine],
                              report_id="r1", **values)
    nobodys = await deliver(governed, operation="AUDIT_OPERATION_REPORTED_PHOTO_DELETED", **values)

    async def seen(actor, **more):
        return [e.entry_id for e in (await entries(governed, actor, target_id=target, **more)).entries]

    assert await seen(platform) == [nobodys, only_mine, shared]
    assert await seen(admin) == [only_mine, shared] and await seen(foreign) == [shared]
    assert await seen(platform, organization_id=mine) == [only_mine, shared]
    assert await seen(admin, organization_id=mine) == [only_mine, shared]
    with fails(OUTSIDE):
        await seen(admin, organization_id=other)
    for person in (governed.person(), governed.person(organizations={mine: ("IN", i.ORGANIZATION_ROLE_MEMBER)})):
        with fails(OUTSIDE):
            await seen(person)
    entry = (await entries(governed, admin, target_id=target)).entries[0]
    assert (entry.operation, entry.producer, entry.report_id, entry.create_time.seconds > 0) == (
        audit_pb2.AUDIT_OPERATION_REPORTED_PHOTO_VIEWED, "media-svc", "r1", True)


async def test_an_event_is_stored_once_and_the_log_is_paged(governed):
    target, platform = str(uuid.uuid4()), governed.person(platform_admin=True)
    values = {"operation": "AUDIT_OPERATION_ACCOUNT_REINSTATED", "actor_account_id": "a", "target_id": target}
    stored = [await deliver(governed, producer="identity-svc", **values) for _ in range(3)]
    await deliver(governed, stored[0], producer="identity-svc", **values)
    first = await entries(governed, platform, target_id=target, page_size=2)
    rest = await entries(governed, platform, target_id=target, page_size=2, page_token=first.next_page_token)
    assert [e.entry_id for e in (*first.entries, *rest.entries)] == stored[::-1] and rest.next_page_token == ""


async def test_an_owners_action_is_visible_to_the_groups_organization(governed):
    organization = new_organization()
    owner = governed.person(organizations={organization: ("IN", i.ORGANIZATION_ROLE_MEMBER)})
    inside = (await governed.create(owner, organization_id=organization)).group_id
    independent = (await governed.create(owner)).group_id
    admin, platform = admin_of(governed, organization), governed.person(platform_admin=True)
    for group_id, readers in ((inside, (admin, platform)), (independent, (platform,))):
        target = str(uuid.uuid4())
        stored = await deliver(governed, producer="call-svc", operation="AUDIT_OPERATION_CALL_ENDED_BY_OWNER",
                               actor_account_id=owner, target_id=target, group_id=group_id)
        for person in (admin, platform):
            found = [e.entry_id for e in (await entries(governed, person, target_id=target)).entries]
            assert found == ([stored] if person in readers else [])


@pytest.mark.parametrize("operation", [0, 99])
async def test_an_unknown_operation_is_not_stored(governed, operation):
    event = events_pb2.DomainEvent(event_id=str(uuid.uuid4()), producer="media-svc", audit_recorded=events_pb2.AuditRecorded(
        operation=operation, actor_account_id="a", target_id="t"))
    consumer = Consumer(messaging, governed.sessions, audit.EVENT_HANDLERS, retry_seconds=0.001)
    assert not await consumer.process(EVENT_TYPES["audit_recorded"], event.SerializeToString(), "media-svc"), "dead letter"
