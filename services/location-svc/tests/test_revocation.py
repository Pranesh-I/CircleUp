"""CU-072: access ends within five seconds of the commit, whatever else fails, and nothing is left behind.

"The commit" is the moment the fake Group's state changes. No test here calls RevokeSharing unless it says so.
"""
from __future__ import annotations

import asyncio
import datetime as dt
import time
import uuid

import grpc
import pytest
from conftest import position
from sqlalchemy import func, insert, select, text

from circleup.location.v1 import location_pb2 as l
from circleup_grpc import error_reason
from location_svc.models import LatestPosition, SharingSession

LIMIT = 5.0


async def scene(world):
    """Ann shares; Ben watches and has seen the first position."""
    group_id, [ann, ben, cem] = world.group_of(3)
    session_id = await world.share(ann, group_id)
    await world.publish(ann, group_id, session_id, 1)
    await world.work()
    stream = world.watch(ben, group_id)
    assert (await asyncio.wait_for(stream.read(), 3)).updated.session_id == session_id
    return group_id, ann, ben, cem, session_id, stream


async def end_of(stream) -> tuple[float, str, str | None, list]:
    seen = []
    try:
        async with asyncio.timeout(LIMIT + 3):
            while (item := await stream.read()) is not grpc.aio.EOF:
                seen.append(item)
    except grpc.aio.AioRpcError as error:
        return time.monotonic(), error.code().name, error_reason(error), seen
    raise AssertionError("the stream ended without a reason")


async def sharing_ends(world, session_id) -> float:
    async with asyncio.timeout(LIMIT + 3):
        while (await world.session(session_id)).status == "ACTIVE":
            await asyncio.sleep(0.02)
    return time.monotonic()


async def test_sessions_and_streams_go_on_while_group_agrees(running):
    group_id, ann, _, _, session_id, stream = await scene(running)
    await asyncio.sleep(4)
    await running.publish(ann, group_id, session_id, 2)
    await running.work()
    assert (await asyncio.wait_for(stream.read(), 2)).updated.session_id == session_id
    assert (await running.session(session_id)).status == "ACTIVE"
    stream.cancel()


async def test_a_removed_member_stops_seeing_and_sharing(running):
    group_id, ann, ben, cem, session_id, stream = await scene(running)
    other = running.watch(cem, group_id)
    await asyncio.wait_for(other.read(), 3)
    running.group.groups[group_id].members -= {ann, ben}
    committed = time.monotonic()
    (ended, code, reason, _), shared_until, last = await asyncio.gather(
        end_of(stream), sharing_ends(running, session_id), asyncio.wait_for(other.read(), LIMIT))
    assert (code, reason) == ("PERMISSION_DENIED", "NOT_A_MEMBER")
    assert ended - committed < LIMIT and shared_until - committed < LIMIT
    assert last.ended_session_id == session_id
    assert (await running.session(session_id)).status == "REVOKED"
    assert await running.stored(session_id) is None
    other.cancel()


@pytest.mark.parametrize("change", ["feature", "suspended", "age"])
async def test_rules_and_account_state_count_too(running, change):
    group_id, ann, ben, _, session_id, stream = await scene(running)
    place = running.group.groups[group_id]
    if change == "feature":
        place.location_enabled = False
    else:
        (place.inactive if change == "suspended" else place.wrong_age).update({ann, ben})
    committed = time.monotonic()
    (ended, _, reason, _), shared_until = await asyncio.gather(end_of(stream), sharing_ends(running, session_id))
    assert reason == {"feature": "FEATURE_DISABLED", "suspended": "ACCOUNT_NOT_ACTIVE", "age": "AGE_NOT_ELIGIBLE"}[change]
    assert max(ended, shared_until) - committed < LIMIT


async def test_everything_ends_when_group_is_down(running):
    _, _, _, _, session_id, stream = await scene(running)
    running.group.down = True
    committed = time.monotonic()
    (ended, code, _, _), shared_until = await asyncio.gather(end_of(stream), sharing_ends(running, session_id))
    assert code == "UNAVAILABLE" and max(ended, shared_until) - committed < LIMIT
    # One failed check would have been survived.
    assert min(ended, shared_until) - committed > 1.5
    # The return of Group revives nothing.
    running.group.down = False
    await asyncio.sleep(1.2)
    assert (await running.session(session_id)).status == "REVOKED"


async def test_one_failed_check_ends_nothing(running):
    group_id, ann, _, _, session_id, stream = await scene(running)
    running.group.down = True
    await asyncio.sleep(1.1)
    running.group.down = False
    await asyncio.sleep(2.5)
    await running.publish(ann, group_id, session_id, 2)
    await running.work()
    assert (await asyncio.wait_for(stream.read(), 2)).updated.session_id == session_id
    stream.cancel()


async def test_a_slow_network_gives_no_extra_time(running):
    """Every answer takes 0.9 s, and the last good one describes the state just before the commit."""
    group_id, ann, ben, _, session_id, stream = await scene(running)
    running.group.delay = 0.9
    await asyncio.sleep(2)
    running.group.groups[group_id].members -= {ann, ben}
    committed = time.monotonic()
    (ended, _, _, _), shared_until = await asyncio.gather(end_of(stream), sharing_ends(running, session_id))
    assert max(ended, shared_until) - committed < LIMIT


async def test_answers_that_are_too_slow_end_everything_in_time(running):
    _, _, _, _, session_id, stream = await scene(running)
    running.group.delay = 1.5
    committed = time.monotonic()
    (ended, _, _, _), shared_until = await asyncio.gather(end_of(stream), sharing_ends(running, session_id))
    assert max(ended, shared_until) - committed < LIMIT


async def test_a_client_that_ignores_everything_gets_nothing_more(running):
    group_id, ann, ben, cem, session_id, stream = await scene(running)
    running.group.groups[group_id].members.remove(ben)
    committed = time.monotonic()
    sequence = 1
    # Ben neither reads nor hangs up; Ann goes on sharing.
    while time.monotonic() - committed < LIMIT:
        sequence += 1
        await running.publish(ann, group_id, session_id, sequence, position(sequence, 0))
        await running.work()
        await asyncio.sleep(0.2)
    assert not running.dependencies.hub._viewers
    allowed = sequence
    for _ in range(3):
        sequence += 1
        await running.publish(ann, group_id, session_id, sequence, position(sequence, 0))
        await running.work()
    _, code, _, seen = await end_of(stream)
    assert code == "PERMISSION_DENIED"
    assert all(item.updated.position.latitude < allowed for item in seen)
    # The client's own later calls are refused as well.
    with pytest.raises(grpc.aio.AioRpcError) as info:
        await running.live(ben, group_id)
    assert error_reason(info.value) == "NOT_A_MEMBER"


async def test_leases_end_access_even_if_the_service_does_nothing(world, fails):
    """No task runs here: neither renewal nor sweep. The time in the database is enough."""
    group_id, [ann, ben] = world.group_of()
    session_id = await world.share(ann, group_id)
    await world.publish(ann, group_id, session_id, 1)
    await world.work()
    assert len(await world.live(ben, group_id)) == 1
    stream = world.watch(ben, group_id)
    committed = time.monotonic()
    ended, code, _, _ = await end_of(stream)
    assert code == "UNAVAILABLE" and ended - committed < LIMIT
    assert await world.live(ben, group_id) == []
    with fails("FAILED_PRECONDITION", "SHARING_ENDED"):
        await world.publish(ann, group_id, session_id, 2)


async def test_revoke_sharing_cuts_at_once_and_can_be_repeated(running, caller):
    group_id, ann, ben, cem, session_id, stream = await scene(running)
    running.group.groups[group_id].members -= {ann, ben}
    committed = time.monotonic()
    async with caller("group-svc") as stub:
        request = l.RevokeSharingRequest(group_id=group_id, account_id=ann, reason="removed")
        assert (await stub.RevokeSharing(request)).revoked_count == 1
        assert (await stub.RevokeSharing(request)).revoked_count == 0
    ended, _, reason, _ = await end_of(stream)
    assert reason == "NOT_A_MEMBER" and ended - committed < 0.9
    assert await running.stored(session_id) is None


async def test_revoke_sharing_for_an_account_or_a_group(world, caller, fails):
    (one, [ann, ben]), (two, _) = world.group_of(), world.group_of()
    world.group.groups[two].members.update({ann, ben})
    shared = [await world.share(who, where) for who in (ann, ben) for where in (one, two)]
    async with caller("identity-svc") as stub:
        assert (await stub.RevokeSharing(l.RevokeSharingRequest(account_id=ann))).revoked_count == 2
        with fails("INVALID_ARGUMENT"):
            await stub.RevokeSharing(l.RevokeSharingRequest())
    async with caller("group-svc") as stub:
        assert (await stub.RevokeSharing(l.RevokeSharingRequest(group_id=one))).revoked_count == 1
    assert [(await world.session(i)).status for i in shared] == ["REVOKED", "REVOKED", "REVOKED", "ACTIVE"]
    async with caller("api-gateway") as stub:
        with fails("PERMISSION_DENIED", "PEER_NOT_AUTHORIZED"):
            await stub.RevokeSharing(l.RevokeSharingRequest(account_id=ben))


async def test_the_end_of_the_time_deletes_the_position_and_tells_viewers(running):
    group_id, ann, _, _, session_id, stream = await scene(running)
    await running.let_expire(session_id)
    assert (await asyncio.wait_for(stream.read(), 2)).ended_session_id == session_id
    await sharing_ends(running, session_id)
    assert (await running.session(session_id)).status == "EXPIRED"
    assert await running.stored(session_id) is None
    stream.cancel()


async def test_no_position_outlives_its_session(world):
    group_id, people = world.group_of(6)
    ids = [await world.share(p, group_id) for p in people]
    await world.hold_lease(*ids)
    for person, session_id in zip(people, ids, strict=True):
        await world.publish(person, group_id, session_id, 1)
    await world.work()
    await world.stop(people[0], group_id, ids[0])
    await world.let_expire(ids[1])
    await world.dependencies.upkeep.end_lapsed()
    async with world.sessions() as session:
        left = await session.scalar(select(func.count()).select_from(LatestPosition).where(
            LatestPosition.session_id.in_([uuid.UUID(i) for i in ids])))
    assert left == 4


async def test_leases_of_more_sessions_than_one_question_may_hold_are_renewed(world):
    """1,000 sharers: questions of at most 500, answered together."""
    people = 1001
    group_id, accounts = world.group_of(people)
    async with world.sessions.begin() as session:
        # Sessions that earlier tests left open would be asked about too.
        await session.execute(text("UPDATE sharing_session SET status = 'REVOKED', end_time = now() WHERE end_time IS NULL"))
        now = await session.scalar(select(func.clock_timestamp()))
        await session.execute(insert(SharingSession), [{
            "session_id": uuid.uuid4(), "group_id": uuid.UUID(group_id), "account_id": a, "consent_time": now, "start_time": now,
            "expire_time": now + dt.timedelta(hours=1),
            "lease_until": now + dt.timedelta(seconds=2.5)} for a in accounts])
    world.group.batches.clear()
    started = time.monotonic()
    await world.dependencies.upkeep.renew_leases()
    took = time.monotonic() - started
    assert sorted(world.group.batches) == [1, 500, 500]
    async with world.sessions() as session:
        assert await session.scalar(text(
            "SELECT count(*) FROM sharing_session WHERE group_id = :g AND lease_until > :before"),
            {"g": uuid.UUID(group_id), "before": now + dt.timedelta(seconds=2.6)}) == people
    assert took < 1
    async with world.sessions.begin() as session:
        await session.execute(text("DELETE FROM sharing_session WHERE group_id = :g"), {"g": uuid.UUID(group_id)})
