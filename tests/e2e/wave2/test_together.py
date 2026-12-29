"""Group decides, Location and Media obey: with the real three services and the approved five seconds."""
from __future__ import annotations

import asyncio
import datetime as dt
import time
import uuid

from conftest import LIMIT
from pictures import private_picture
from sqlalchemy import func, insert, select, text

from circleup.group.v1 import group_pb2 as g
from circleup.identity.v1 import identity_pb2 as i
from circleup.media.v1 import media_pb2 as m
from group_svc.models import Group, Membership
from location_svc.models import SharingSession


async def test_members_share_with_each_other_and_an_outsider_sees_nothing(trip, refuses):
    group_id, (owner, ann, _) = await trip.new_group(3)
    session_id = await trip.share_position(ann, group_id)
    (seen,) = await trip.location.live(owner, group_id)
    assert (seen.session_id, seen.account_id) == (session_id, ann)
    photo = await trip.media.share(ann, group_id, private_picture("JPEG", 1))
    assert await trip.media.album(owner, group_id) == [photo.photo_id]
    link = await trip.media.call(owner, "CreateDownloadUrl", m.CreateDownloadUrlRequest(
        group_id=group_id, photo_id=photo.photo_id, variant=m.PHOTO_VARIANT_ORIGINAL))
    status, received = trip.media.send(link.download)
    assert status == 200 and b"GPSLatitude" not in received
    other_group, (stranger, _) = await trip.new_group(2)
    for outsider in (stranger, trip.people.new()):
        await refuses(outsider, group_id, "PERMISSION_DENIED", "NOT_A_MEMBER")
    assert await trip.location.live(stranger, other_group) == [] and await trip.media.album(stranger, other_group) == []


async def test_a_removed_member_loses_both_and_the_others_go_on(trip, refuses):
    group_id, (owner, ann, ben) = await trip.new_group(3)
    anns, bens = await trip.share_position(ann, group_id), await trip.share_position(ben, group_id)
    photo = await trip.media.share(ann, group_id)
    ann_watches, owner_watches = await trip.watch(ann, group_id, bens), await trip.watch(owner, group_id, anns)
    await trip.remove(owner, group_id, ann)
    committed = time.monotonic()
    (ended, code, reason), told, over = await asyncio.gather(
        trip.refused(ann_watches), trip.told_of_end(owner_watches, anns), trip.sharing_ends(anns))
    print(f"removed member: view {ended - committed:.2f} s, others told {told - committed:.2f} s")
    assert (code, reason) == ("PERMISSION_DENIED", "NOT_A_MEMBER")
    assert max(ended, told, over) - committed < LIMIT
    await refuses(ann, group_id, "PERMISSION_DENIED", "NOT_A_MEMBER")
    assert [p.session_id for p in await trip.location.live(owner, group_id)] == [bens]
    assert await trip.media.album(ben, group_id) == [photo.photo_id]
    owner_watches.cancel()


async def test_a_group_that_becomes_too_small_stops_new_activity(trip, refuses):
    group_id, (owner, ann) = await trip.new_group(2)
    session_id, photo = await trip.share_position(owner, group_id), await trip.media.share(owner, group_id)
    await trip.group(ann, "LeaveGroup", g.LeaveGroupRequest(group_id=group_id))
    committed = time.monotonic()
    assert await trip.sharing_ends(session_id) - committed < LIMIT
    await refuses(owner, group_id, "FAILED_PRECONDITION", "GROUP_NOT_ACTIVE", views=False)
    assert await trip.media.album(owner, group_id) == [photo.photo_id]


async def test_a_suspended_account_loses_both(trip, refuses):
    group_id, (owner, ann) = await trip.new_group(2)
    session_id = await trip.share_position(ann, group_id)
    stream = await trip.watch(ann, group_id, session_id)
    trip.people.suspended.add(ann)
    committed = time.monotonic()
    (ended, _, reason), over = await asyncio.gather(trip.refused(stream), trip.sharing_ends(session_id))
    assert reason == "ACCOUNT_NOT_ACTIVE" and max(ended, over) - committed < LIMIT
    await refuses(ann, group_id, "PERMISSION_DENIED", "ACCOUNT_NOT_ACTIVE")
    assert await trip.location.live(owner, group_id) == []


async def test_a_suspended_group_loses_both_until_it_is_reinstated(trip, refuses):
    group_id, (owner, ann) = await trip.new_group(2)
    administrator = trip.people.new(platform=True)
    session_id, photo = await trip.share_position(ann, group_id), await trip.media.share(ann, group_id)
    stream = await trip.watch(owner, group_id, session_id)
    await trip.group(administrator, "SuspendGroup", g.SuspendGroupRequest(group_id=group_id, reason="spam"))
    committed = time.monotonic()
    (ended, _, reason), over = await asyncio.gather(trip.refused(stream), trip.sharing_ends(session_id))
    assert reason == "GROUP_NOT_ACTIVE" and max(ended, over) - committed < LIMIT
    await refuses(ann, group_id, "FAILED_PRECONDITION", "GROUP_NOT_ACTIVE")
    await trip.group(administrator, "ReinstateGroup", g.ReinstateGroupRequest(group_id=group_id, reason="settled"))
    # Sharing needs a new consent; photos are simply there again.
    assert await trip.location.live(owner, group_id) == []
    assert await trip.media.album(owner, group_id) == [photo.photo_id]


async def test_a_rule_that_switches_location_off_leaves_photos_alone(trip, fails):
    organization = str(uuid.uuid4())
    group_id, (owner, ann) = await trip.new_group(2, organization)
    administrator = trip.people.new({organization: i.ORGANIZATION_ROLE_ADMIN})
    session_id = await trip.share_position(ann, group_id)
    stream = await trip.watch(owner, group_id, session_id)
    where = {"scope": g.RULE_SCOPE_ORGANIZATION, "scope_id": organization}
    before = (await trip.group(administrator, "GetActiveRules", g.GetActiveRulesRequest(**where))).active.revision
    await trip.group(administrator, "CreateRuleRevision", g.CreateRuleRevisionRequest(
        **where, rules=g.RuleSet(location_enabled=False), expected_revision=before, reason="exams"))
    committed = time.monotonic()
    (ended, _, reason), over = await asyncio.gather(trip.refused(stream), trip.sharing_ends(session_id))
    assert reason == "FEATURE_DISABLED" and max(ended, over) - committed < LIMIT
    with fails("FAILED_PRECONDITION", "FEATURE_DISABLED"):
        await trip.location.share(ann, group_id)
    photo = await trip.media.share(ann, group_id)
    assert await trip.media.album(owner, group_id) == [photo.photo_id]


async def test_nothing_is_allowed_while_accounts_cannot_be_checked(trip, refuses):
    group_id, (owner, ann) = await trip.new_group(2)
    session_id = await trip.share_position(ann, group_id)
    stream = await trip.watch(owner, group_id, session_id)
    trip.people.down = True
    failed = time.monotonic()
    (ended, code, _), over = await asyncio.gather(trip.refused(stream), trip.sharing_ends(session_id))
    assert code == "UNAVAILABLE" and max(ended, over) - failed < LIMIT
    await refuses(ann, group_id, "UNAVAILABLE")
    trip.people.down = False
    assert await trip.location.live(owner, group_id) == []  # nothing is revived
    await trip.share_position(ann, group_id)


async def test_group_keeps_up_with_two_hundred_sharers(trip, caplog, monkeypatch):
    """200 people in 20 groups: nobody's sharing ends for lack of an answer.

    All services share one Python process here, so this is no load test. For 1,000 people see README.md; CU-162 decides.
    """
    groups = [(uuid.uuid4(), [(uuid.uuid4(), trip.people.new()) for _ in range(10)]) for _ in range(20)]
    async with trip.group_sessions.begin() as session:
        now = await session.scalar(select(func.now()))
        await session.execute(insert(Group), [{
            "group_id": group_id, "name": "Many", "region": "IN", "owner_membership_id": members[0][0], "activate_time": now}
            for group_id, members in groups])
        await session.execute(insert(Membership), [{"membership_id": key, "group_id": group_id, "account_id": account_id}
                                                   for group_id, members in groups for key, account_id in members])
    async with trip.location.sessions.begin() as session:
        now = await session.scalar(select(func.clock_timestamp()))
        await session.execute(insert(SharingSession), [{
            "session_id": uuid.uuid4(), "group_id": group_id, "account_id": account_id, "consent_time": now, "start_time": now,
            "expire_time": now + dt.timedelta(hours=1), "lease_until": now + dt.timedelta(seconds=3)}
            for group_id, members in groups for _, account_id in members])
    permissions, times = trip.location.dependencies.permissions, []
    recheck = permissions.recheck

    async def timed(pairs):
        started = time.monotonic()
        try:
            return await recheck(pairs)
        finally:
            times.append((time.monotonic() - started, len(pairs)))

    monkeypatch.setattr(permissions, "recheck", timed)
    # Five leases with the service's own renewal, once a second.
    await asyncio.sleep(15)
    full = sorted(took for took, sessions in times if sessions == 200)
    failed = caplog.text.count("lease check of")
    print(f"200 sharers: {len(full)} full checks, median {full[len(full) // 2]:.2f} s, slowest {full[-1]:.2f} s, {failed} failed")
    assert failed == 0
    async with trip.location.sessions() as session:
        active = await session.scalar(text(
            "SELECT count(*) FROM sharing_session WHERE status = 'ACTIVE' AND lease_until > now()"))
    assert active == 200
