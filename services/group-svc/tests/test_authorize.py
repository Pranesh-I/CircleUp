"""CU-040: every cell of the approved role and state table, written out independently of policy.py."""
from __future__ import annotations

import time
import uuid

import pytest
from fake_identity import Person
from sqlalchemy import func, insert, update

from circleup.common.v1 import actions_pb2
from circleup.group.v1 import group_pb2 as g
from circleup.identity.v1 import identity_pb2 as i
from group_svc.models import Group, Membership

# A = allowed, otherwise the denial reason.
A, P, N, S, H, F = "", "PERMISSION_DENIED", "NOT_A_MEMBER", "GROUP_NOT_ACTIVE", "GROUP_HAS_MEMBERS", "FEATURE_DISABLED"
AGE = "AGE_NOT_ELIGIBLE"
COLUMNS = ("active member", "active owner", "small member", "small owner", "suspended", "closed", "former", "stranger")
# "small" is pending or restricted. The groups have at least two members.
TABLE = {
    "GROUP_VIEW":         (A, A, A, A, S, S, N, N),
    "GROUP_UPDATE":       (P, A, P, A, S, S, N, N),
    "GROUP_CLOSE":        (P, H, P, H, S, S, N, N),
    "MEMBER_INVITE":      (P, A, P, A, S, S, N, N),
    "MEMBER_REMOVE":      (P, A, P, A, S, S, N, N),
    "OWNERSHIP_TRANSFER": (P, A, P, A, S, S, N, N),
    "LOCATION_SHARE":     (A, A, S, S, S, S, N, N),
    "LOCATION_VIEW":      (A, A, A, A, S, S, N, N),
    "PIN_CREATE":         (A, A, S, S, S, S, N, N),
    "PHOTO_UPLOAD":       (A, A, S, S, S, S, N, N),
    "PHOTO_VIEW":         (A, A, A, A, S, S, N, N),
    "PHOTO_DELETE":       (A, A, A, A, S, S, N, N),
    "EXPENSE_CREATE":     (A, A, S, S, S, S, N, N),
    "EXPENSE_VIEW":       (A, A, A, A, S, S, N, N),
    "EXPENSE_UPDATE":     (A, A, A, A, S, S, N, N),
    "SETTLEMENT_PROPOSE": (A, A, A, A, A, A, A, N),
    "SETTLEMENT_DECIDE":  (A, A, A, A, A, A, A, N),
    "CALL_START":         (A, A, S, S, S, S, N, N),
    "CALL_JOIN":          (A, A, S, S, S, S, N, N),
    "CALL_VIEW":          (A, A, A, A, S, S, N, N),
    "CALL_END":           (A, A, A, A, S, S, N, N),
    "EVENT_CREATE":       (A, A, S, S, S, S, N, N),
    "EVENT_VIEW":         (A, A, A, A, S, S, N, N),
    "EVENT_UPDATE":       (A, A, A, A, S, S, N, N),
    "EVENT_RSVP":         (A, A, S, S, S, S, N, N),
    "MESSAGE_SEND":       (A, A, S, S, S, S, N, N),
}
AGE_REFUSED = {"LOCATION_SHARE", "LOCATION_VIEW", "PIN_CREATE", "PHOTO_UPLOAD", "EXPENSE_CREATE", "CALL_START", "CALL_JOIN",
               "EVENT_CREATE", "EVENT_RSVP", "MESSAGE_SEND"}
SWITCHED_OFF = {
    "location_enabled": {"LOCATION_SHARE", "LOCATION_VIEW", "PIN_CREATE"},
    "images_enabled": {"PHOTO_UPLOAD", "PHOTO_VIEW"},
    "expenses_enabled": {"EXPENSE_CREATE", "EXPENSE_VIEW", "EXPENSE_UPDATE"},
    "calls_enabled": {"CALL_START", "CALL_JOIN", "CALL_VIEW"},
    "events_enabled": {"EVENT_CREATE", "EVENT_VIEW", "EVENT_UPDATE", "EVENT_RSVP"},
}


def expected(column: str) -> dict[str, str]:
    return {name: cells[COLUMNS.index(column)] for name, cells in TABLE.items()}


def test_table_covers_every_action():
    assert {f"ACTION_{name}" for name in TABLE} == {n for n, v in actions_pb2.Action.items() if v}


@pytest.fixture
async def location(caller):
    async with caller("location-svc") as stub:
        yield stub


async def ask(stub, account_id, group_id, *names) -> dict[str, str]:
    """Denial reasons, asked one by one and in a batch. Both must agree."""
    requests = [g.AuthorizeRequest(account_id=account_id, group_id=group_id, action=f"ACTION_{n}") for n in names or TABLE]
    single = []
    for request in requests:
        reply = await stub.Authorize(request)
        assert reply.allowed == (not reply.denial_reason)
        single.append(reply.denial_reason)
    batch = await stub.AuthorizeSessions(g.AuthorizeSessionsRequest(sessions=requests))
    assert [(d.allowed, d.denial_reason) for d in batch.decisions] == [(not r, r) for r in single]
    return dict(zip(names or TABLE, single, strict=True))


async def test_active_group_former_member_and_stranger(world, location):
    group_id, (owner, member, former) = await world.group_of(3)
    await world.remove(owner, group_id, former)
    assert await ask(location, member, group_id) == expected("active member")
    assert await ask(location, owner, group_id) == expected("active owner")
    assert await ask(location, former, group_id) == expected("former")
    assert await ask(location, world.person(), group_id) == expected("stranger")


async def test_restricted_group(world, location):
    group_id, (owner, member) = await world.group_of(2)
    world.rules.rules.group_minimum_size = 3
    assert (await world.get(owner, group_id)).status == g.GROUP_STATUS_RESTRICTED
    assert await ask(location, member, group_id) == expected("small member")
    assert await ask(location, owner, group_id) == expected("small owner")


async def test_pending_group(world, location):
    world.rules.rules.group_minimum_size = 3
    group_id, (owner,) = await world.group_of(1)
    # An owner who is alone may close the group. Nothing else differs.
    assert await ask(location, owner, group_id) == expected("small owner") | {"GROUP_CLOSE": A}
    member = world.person()
    await world.accept(member, await world.invite(owner, group_id))
    assert (await world.get(owner, group_id)).status == g.GROUP_STATUS_PENDING
    assert await ask(location, member, group_id) == expected("small member")


@pytest.mark.parametrize(("state", "column"), [("suspend_time", "suspended"), ("close_time", "closed")])
async def test_suspended_and_closed_groups(world, location, state, column):
    group_id, (owner, member, former) = await world.group_of(3)
    await world.remove(owner, group_id, former)
    async with world.sessions.begin() as session:
        await session.execute(update(Group).where(Group.group_id == uuid.UUID(group_id)).values({state: func.now()}))
    assert await ask(location, owner, group_id) == expected(column)
    assert await ask(location, member, group_id) == expected(column)
    assert await ask(location, former, group_id) == expected("former"), "a former member still settles"
    assert await ask(location, world.person(), group_id) == expected("stranger")


@pytest.mark.parametrize("feature", SWITCHED_OFF)
async def test_disabled_feature(world, location, feature):
    group_id, (_, member) = await world.group_of(2)
    setattr(world.rules.rules, feature, False)
    assert await ask(location, member, group_id) == expected("active member") | dict.fromkeys(SWITCHED_OFF[feature], F)


@pytest.mark.parametrize("bound", [("join_minimum_age", 31), ("join_maximum_age", 29)])
async def test_member_outside_a_tightened_age_range(world, location, bound):
    group_id, (_, member) = await world.group_of(2)
    setattr(world.rules.rules, *bound)
    assert await ask(location, member, group_id) == expected("active member") | dict.fromkeys(AGE_REFUSED, AGE)


async def test_suspended_account_may_do_nothing(world, location):
    group_id, (_, member) = await world.group_of(2)
    world.identity.people[member].status = i.ACCOUNT_STATUS_SUSPENDED
    assert await ask(location, member, group_id) == {n: r or "ACCOUNT_NOT_ACTIVE" for n, r in expected("active member").items()}


async def test_answer_carries_state_role_rules_and_members(world, location):
    group_id, (owner, member, former) = await world.group_of(3)
    await world.remove(owner, group_id, former)
    world.rules.revision = 12

    async def authorize(account_id, group=group_id, action=actions_pb2.ACTION_GROUP_VIEW):
        return await location.Authorize(g.AuthorizeRequest(account_id=account_id, group_id=group, action=action))

    reply = await authorize(owner)
    assert (reply.group_status, reply.role, reply.rules_revision) == (g.GROUP_STATUS_ACTIVE, g.MEMBER_ROLE_OWNER, 12)
    assert reply.rules == world.rules.rules and list(reply.member_account_ids) == [owner, member]
    assert (await authorize(member)).role == g.MEMBER_ROLE_MEMBER
    settle = await authorize(former, action=actions_pb2.ACTION_SETTLEMENT_PROPOSE)
    assert settle.allowed and settle.role == g.MEMBER_ROLE_UNSPECIFIED and not settle.member_account_ids
    # The answer is the same for a stranger, an unknown group and nonsense.
    stranger, unknown = world.person(), str(uuid.uuid4())
    for account_id, group in ((stranger, group_id), (owner, unknown), (owner, "?"), ("", group_id), ("\x00", group_id)):
        assert await authorize(account_id, group) == g.AuthorizeResponse(denial_reason=N)


async def test_unknown_action_is_refused(world, location):
    group_id, (owner, _) = await world.group_of(2)
    for action in (0, 999):
        request = g.AuthorizeRequest(account_id=owner, group_id=group_id, action=action)
        assert (await location.Authorize(request)).denial_reason == P
        reply = await location.AuthorizeSessions(g.AuthorizeSessionsRequest(sessions=[request]))
        assert reply.decisions[0].denial_reason == P


async def test_no_answer_when_identity_is_down(world, location, fails):
    group_id, (owner, _) = await world.group_of(2)
    request = g.AuthorizeRequest(account_id=owner, group_id=group_id, action=actions_pb2.ACTION_LOCATION_SHARE)
    world.identity.down = True
    with fails("UNAVAILABLE"):
        await location.Authorize(request)
    with fails("UNAVAILABLE"):
        await location.AuthorizeSessions(g.AuthorizeSessionsRequest(sessions=[request]))


async def test_changes_count_from_the_next_decision(world, location):
    group_id, (owner, member) = await world.group_of(2)
    share = "LOCATION_SHARE"
    assert await ask(location, member, group_id, share) == {share: A}
    world.rules.rules.location_enabled = False
    assert await ask(location, member, group_id, share) == {share: F}
    world.rules.rules.location_enabled = True
    await world.remove(owner, group_id, member)
    assert await ask(location, member, group_id, share) == {share: N}
    assert await ask(location, owner, group_id, share) == {share: S}, "the group fell below its minimum"


async def test_callers_are_limited(world, caller, fails):
    request = g.AuthorizeRequest(account_id="a", group_id="b", action=1)
    async with caller("identity-svc") as stub:
        with fails("PERMISSION_DENIED", "PEER_NOT_AUTHORIZED"):
            await stub.Authorize(request)
    with fails("PERMISSION_DENIED", "PEER_NOT_AUTHORIZED"):
        await world.stub.AuthorizeSessions(g.AuthorizeSessionsRequest(sessions=[request]))


async def test_500_sessions_are_answered_well_within_a_second(world, location, fails):
    """The worst case: 500 people, each in a different group of 20."""
    groups, members, asked = [], [], []
    for _ in range(500):
        group_id, people = uuid.uuid4(), [str(uuid.uuid4()) for _ in range(20)]
        stays = [{"membership_id": uuid.uuid4(), "group_id": group_id, "account_id": p} for p in people]
        members += stays
        groups.append({"group_id": group_id, "name": "g", "region": "IN", "owner_membership_id": stays[0]["membership_id"]})
        world.identity.people[people[1]] = Person()
        asked.append(g.AuthorizeRequest(account_id=people[1], group_id=str(group_id), action=actions_pb2.ACTION_CALL_JOIN))
    async with world.sessions.begin() as session:
        await session.execute(insert(Group), groups)
        await session.execute(insert(Membership), members)
    world.identity.calls.clear()
    times = []
    for _ in range(5):
        started = time.perf_counter()
        reply = await location.AuthorizeSessions(g.AuthorizeSessionsRequest(sessions=asked), timeout=1.0)
        times.append(time.perf_counter() - started)
        assert all(d.allowed for d in reply.decisions) and len(reply.decisions) == 500
    print("AuthorizeSessions, 500 sessions, seconds:", [round(t, 3) for t in times])
    assert sorted(times)[2] < 0.5
    assert world.identity.calls == ["CheckEligibilityBatch"] * 5, "one Identity call per batch"
    with fails("INVALID_ARGUMENT"):
        await location.AuthorizeSessions(g.AuthorizeSessionsRequest(sessions=[*asked, asked[0]]))
