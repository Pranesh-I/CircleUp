"""CU-073: consent that ended stays ended, strangers see nothing, and order never depends on arrival."""
from __future__ import annotations

import asyncio
import datetime as dt
import random
import uuid

import grpc
import pytest
from conftest import position

from circleup_grpc import error_reason
from location_svc import samples, store
from location_svc.values import Place


def sample(group_id, account_id, session_id, sequence, like=None) -> store.Sample:
    where = like or position(sequence, sequence)
    return store.Sample(uuid.UUID(session_id), uuid.UUID(group_id), account_id, sequence, Place(
        where.latitude, where.longitude, where.accuracy_meters, where.capture_time.ToDatetime(tzinfo=dt.UTC)))


async def queue(world, *entries: store.Sample) -> None:
    """Put entries into the stream as they are, past the checks of the API."""
    for entry in entries:
        await world.dependencies.redis.xadd(samples.STREAM, {"sample": samples.encode(entry)})


@pytest.mark.parametrize("how", ["stopped", "expired", "revoked", "lapsed"])
async def test_queued_points_never_revive_a_session_that_ended(world, how):
    group_id, [ann, ben] = world.group_of()
    session_id = await world.share(ann, group_id)
    await world.publish(ann, group_id, session_id, 1)  # accepted, still in the queue
    if how == "stopped":
        await world.stop(ann, group_id, session_id)
    elif how == "expired":
        await world.let_expire(session_id)
    elif how == "revoked":
        async with world.sessions.begin() as session:
            await store.revoke(session, uuid.UUID(group_id), ann)
    else:
        await asyncio.sleep(3.1)
    await queue(world, sample(group_id, ann, session_id, 2))
    assert await world.work() == 2  # confirmed and gone, but not stored
    assert await world.stored(session_id) is None
    assert await world.live(ben, group_id) == []
    assert await world.queue.xlen(samples.STREAM) == 0
    await world.dependencies.upkeep.end_lapsed()
    assert (await world.session(session_id)).status != "ACTIVE"


async def test_a_point_of_the_old_session_does_not_enter_the_new_one(world):
    group_id, [ann, ben] = world.group_of()
    old = await world.share(ann, group_id)
    await world.publish(ann, group_id, old, 9, position(9, 9))
    await world.stop(ann, group_id, old)
    new = await world.share(ann, group_id)
    await world.work()
    assert await world.live(ben, group_id) == []
    await world.publish(ann, group_id, new, 1, position(1, 1))
    await world.work()
    [seen] = await world.live(ben, group_id)
    assert (seen.session_id, seen.position.latitude) == (new, 1)


async def test_stop_wins_against_a_worker_that_stores_at_the_same_moment(world):
    group_id, [ann, _] = world.group_of()
    for _ in range(15):
        session_id = await world.share(ann, group_id)
        await world.publish(ann, group_id, session_id, 1)
        await asyncio.gather(world.worker.step(20), world.stop(ann, group_id, session_id))
        await world.work()
        assert await world.stored(session_id) is None


async def test_replayed_and_out_of_order_points_never_replace_a_newer_one(world):
    group_id, [ann, ben] = world.group_of()
    session_id = await world.share(ann, group_id)
    await world.hold_lease(session_id)
    order = [*range(1, 11), *range(1, 11)]
    random.Random(7).shuffle(order)
    highest = 0
    for sequence in order:
        await queue(world, sample(group_id, ann, session_id, sequence))
        await world.work()
        highest = max(highest, sequence)
        assert (await world.stored(session_id)).sequence == highest
    # The same number again, with another place.
    await queue(world, sample(group_id, ann, session_id, 10, position(77, 77)))
    # And all in one batch, the newest in the middle.
    await queue(world, *(sample(group_id, ann, session_id, n) for n in (11, 13, 12, 3)))
    await world.work()
    [seen] = await world.live(ben, group_id)
    assert (seen.position.latitude, (await world.stored(session_id)).sequence) == (13, 13)


async def test_a_point_that_names_another_group_or_account_is_dropped(world):
    (one, [ann, ben]), (two, _) = world.group_of(), world.group_of()
    session_id = await world.share(ann, one)
    await queue(world, sample(two, ann, session_id, 1), sample(one, ben, session_id, 2), sample(one, ann, str(uuid.uuid4()), 3))
    assert await world.work() == 3
    assert await world.stored(session_id) is None


async def test_a_stranger_and_a_former_member_get_no_position_from_any_method(world):
    group_id, [ann, ben] = world.group_of()
    session_id = await world.share(ann, group_id)
    await world.publish(ann, group_id, session_id, 1)
    await world.work()
    world.group.groups[group_id].members.discard(ben)
    for account in (ben, str(uuid.uuid4())):
        for attempt in (world.live(account, group_id), world.watch(account, group_id).read()):
            with pytest.raises(grpc.aio.AioRpcError) as info:
                await attempt
            assert error_reason(info.value) == "NOT_A_MEMBER"


async def test_a_member_of_one_group_sees_only_that_group(world):
    (one, [ann, ben]), (two, [cem, _]) = world.group_of(), world.group_of()
    world.group.groups[two].members.add(ann)
    first, second = await world.share(ann, one), await world.share(ann, two)
    await world.publish(ann, one, first, 1, position(1, 1))
    await world.publish(ann, two, second, 1, position(2, 2))
    await world.work()
    assert [p.session_id for p in await world.live(ben, one)] == [first]
    assert [p.session_id for p in await world.live(cem, two)] == [second]
