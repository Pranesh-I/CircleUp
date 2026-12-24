"""CU-068: starting, listing and stopping a sharing session."""
from __future__ import annotations

import asyncio
import datetime as dt
import uuid

import pytest
from conftest import position

from circleup.group.v1 import group_pb2 as g
from circleup.location.v1 import location_pb2 as l
from location_svc.redis_client import RedisSettings


def start(group_id, **values):
    return l.StartSharingRequest(**({"group_id": group_id, "duration": l.SHARING_DURATION_ONE_HOUR, "consent": True} | values))


@pytest.mark.parametrize(("duration", "minutes"), [
    (l.SHARING_DURATION_FIFTEEN_MINUTES, 15), (l.SHARING_DURATION_ONE_HOUR, 60), (l.SHARING_DURATION_FOUR_HOURS, 240)])
async def test_a_session_lasts_exactly_as_long_as_chosen(world, duration, minutes):
    group_id, [ann, _] = world.group_of()
    session = (await world.call(ann, "StartSharing", start(group_id, duration=duration))).session
    assert session.expire_time.ToDatetime() - session.start_time.ToDatetime() == dt.timedelta(minutes=minutes)
    assert (session.group_id, session.account_id, session.status) == (group_id, ann, l.SHARING_STATUS_ACTIVE)
    assert (await world.session(session.session_id)).consent_time is not None
    assert list((await world.call(ann, "ListMySharing", l.ListMySharingRequest())).sessions) == [session]


async def test_nothing_starts_without_consent_or_with_another_duration(world, fails):
    group_id, [ann, _] = world.group_of()
    with fails("FAILED_PRECONDITION", "CONSENT_REQUIRED"):
        await world.call(ann, "StartSharing", start(group_id, consent=False))
    for duration in (l.SHARING_DURATION_UNSPECIFIED, 9):
        with fails("INVALID_ARGUMENT"):
            await world.call(ann, "StartSharing", start(group_id, duration=duration))
    with fails("INVALID_ARGUMENT"):
        await world.call(ann, "StartSharing", start("not-an-id"))
    with fails("UNAUTHENTICATED"):
        await world.call(None, "StartSharing", start(group_id))
    assert not (await world.call(ann, "ListMySharing", l.ListMySharingRequest())).sessions


async def test_group_decides_and_no_answer_means_no(world, fails):
    group_id, [ann, _] = world.group_of()
    place = world.group.groups[group_id]
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await world.share(str(uuid.uuid4()), group_id)
    place.status = g.GROUP_STATUS_RESTRICTED
    with fails("FAILED_PRECONDITION", "GROUP_NOT_ACTIVE"):
        await world.share(ann, group_id)
    place.status, place.location_enabled = g.GROUP_STATUS_ACTIVE, False
    with fails("FAILED_PRECONDITION", "FEATURE_DISABLED"):
        await world.share(ann, group_id)
    place.location_enabled = True
    place.wrong_age.add(ann)
    with fails("PERMISSION_DENIED", "AGE_NOT_ELIGIBLE"):
        await world.share(ann, group_id)
    place.wrong_age.clear()
    world.group.down = True
    with fails("UNAVAILABLE"):
        await world.share(ann, group_id)
    world.group.down, world.group.delay = False, 3.2
    with fails("UNAVAILABLE"):
        await world.share(ann, group_id)
    assert not (await world.call(ann, "ListMySharing", l.ListMySharingRequest())).sessions


async def test_a_new_consent_replaces_the_earlier_session(world):
    group_id, [ann, _] = world.group_of()
    first = await world.share(ann, group_id)
    others = await asyncio.gather(*(world.share(ann, group_id) for _ in range(5)))
    [active] = (await world.call(ann, "ListMySharing", l.ListMySharingRequest())).sessions
    assert active.session_id in others
    assert (await world.session(first)).status == "STOPPED"


async def test_stopping_deletes_the_position_works_without_group_and_can_be_repeated(world):
    group_id, [ann, ben] = world.group_of()
    session_id = await world.share(ann, group_id)
    await world.publish(ann, group_id, session_id, 1)
    await world.work()
    assert [p.session_id for p in await world.live(ben, group_id)] == [session_id]
    world.group.down = True
    stopped = await world.stop(ann, group_id, session_id)
    assert stopped.status == l.SHARING_STATUS_STOPPED
    assert await world.stop(ann, group_id, session_id) == stopped
    assert await world.stored(session_id) is None
    world.group.down = False
    assert await world.live(ben, group_id) == []


async def test_stopping_works_without_redis_and_after_leaving(world, pki, tmp_path):
    group_id, [ann, _] = world.group_of()
    session_id = await world.share(ann, group_id)
    (tmp_path / "password").write_text("x")
    # Port 1 is closed.
    nowhere = RedisSettings("127.0.0.1", "location-svc", "x", pki["location-svc"] / "ca.crt", port=1).client()
    world.dependencies.upkeep._redis = nowhere
    world.group.groups[group_id].members.clear()
    async with asyncio.timeout(2):
        assert (await world.stop(ann, group_id, session_id)).status == l.SHARING_STATUS_STOPPED
    await nowhere.aclose()


async def test_only_the_owner_of_a_session_stops_it(world, fails):
    group_id, [ann, ben] = world.group_of()
    session_id = await world.share(ann, group_id)
    for account, group, session in ((ben, group_id, session_id), (ann, str(uuid.uuid4()), session_id),
                                    (ann, group_id, str(uuid.uuid4()))):
        with fails("NOT_FOUND"):
            await world.stop(account, group, session)
    assert (await world.session(session_id)).status == "ACTIVE"


async def test_an_expired_session_is_hidden_at_once_and_stopping_it_says_expired(world, fails):
    group_id, [ann, ben] = world.group_of()
    session_id = await world.share(ann, group_id)
    await world.publish(ann, group_id, session_id, 1)
    await world.work()
    await world.let_expire(session_id)
    assert await world.live(ben, group_id) == []
    assert not (await world.call(ann, "ListMySharing", l.ListMySharingRequest())).sessions
    with fails("FAILED_PRECONDITION", "SHARING_ENDED"):
        await world.publish(ann, group_id, session_id, 2)
    assert (await world.stop(ann, group_id, session_id)).status == l.SHARING_STATUS_EXPIRED


async def test_live_positions_need_an_active_group_and_a_current_member(world, fails):
    group_id, [ann, ben] = world.group_of()
    session_id = await world.share(ann, group_id)
    await world.publish(ann, group_id, session_id, 1, position(0, 0))
    await world.work()
    [seen] = await world.live(ben, group_id)
    assert (seen.account_id, seen.position.latitude) == (ann, 0)
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await world.live(str(uuid.uuid4()), group_id)
    world.group.groups[group_id].status = g.GROUP_STATUS_PENDING
    with fails("FAILED_PRECONDITION", "GROUP_NOT_ACTIVE"):
        await world.live(ben, group_id)
