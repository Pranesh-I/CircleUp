"""CU-071: the live stream inside Location. The WebSocket is tested in gateway/tests/test_location_stream.py."""
from __future__ import annotations

import asyncio
import uuid

import grpc
import pytest
from conftest import position

from circleup.group.v1 import group_pb2 as g
from circleup.location.v1 import location_pb2 as l
from circleup_grpc import ServiceSettings, error_reason
from location_svc.live import MAX_PER_ACCOUNT, viewer_places


async def following(stream, seconds: float = 5):
    return await asyncio.wait_for(stream.read(), seconds)


async def test_a_viewer_gets_the_stored_state_then_each_change_and_the_end(running):
    world = running
    group_id, [ann, ben, cem] = world.group_of(3)
    first = await world.share(ann, group_id)
    await world.publish(ann, group_id, first, 1, position(1, 1))
    await world.work()
    stream = world.watch(ben, group_id)
    seen = await following(stream)
    assert (seen.updated.session_id, seen.updated.account_id, seen.updated.position.latitude) == (first, ann, 1)
    second = await world.share(cem, group_id)
    await world.publish(cem, group_id, second, 1, position(2, 2))
    await world.work()
    assert (await following(stream, 0.9)).updated.session_id == second  # announced, not found by the regular read
    await world.publish(ann, group_id, first, 2, position(3, 3))
    await world.work()
    assert (await following(stream)).updated.position.latitude == 3
    await world.stop(ann, group_id, first)
    assert (await following(stream, 0.9)).ended_session_id == first
    # A new connection reads what is stored now.
    again = world.watch(ben, group_id)
    assert (await following(again)).updated.session_id == second
    stream.cancel()
    again.cancel()


async def test_changes_arrive_without_redis_pub_sub(running, monkeypatch):
    world = running
    group_id, [ann, ben] = world.group_of()

    async def lost(*_, **__):
        return None

    monkeypatch.setattr("location_svc.worker.notify", lost)
    session_id = await world.share(ann, group_id)
    stream = world.watch(ben, group_id)
    await asyncio.sleep(0.3)
    await world.publish(ann, group_id, session_id, 1)
    await world.work()
    assert (await following(stream, 2)).updated.session_id == session_id
    stream.cancel()


async def refused(stream) -> tuple[str, str | None]:
    with pytest.raises(grpc.aio.AioRpcError) as info:
        await following(stream)
    return info.value.code().name, error_reason(info.value)


async def test_only_current_members_of_an_active_group_with_the_feature_may_watch(running):
    world = running
    group_id, [ann, ben] = world.group_of()
    session_id = await world.share(ann, group_id)
    await world.publish(ann, group_id, session_id, 1)
    await world.work()
    place = world.group.groups[group_id]
    assert await refused(world.watch(str(uuid.uuid4()), group_id)) == ("PERMISSION_DENIED", "NOT_A_MEMBER")
    assert await refused(world.watch(ben, str(uuid.uuid4()))) == ("PERMISSION_DENIED", "NOT_A_MEMBER")
    with world.acting(None):
        assert await refused(world.stub.WatchLiveLocations(l.WatchLiveLocationsRequest(group_id=group_id))) == (
            "UNAUTHENTICATED", "UNAUTHENTICATED")
    for status in (g.GROUP_STATUS_PENDING, g.GROUP_STATUS_RESTRICTED, g.GROUP_STATUS_SUSPENDED, g.GROUP_STATUS_CLOSED):
        place.status = status
        assert await refused(world.watch(ben, group_id)) == ("FAILED_PRECONDITION", "GROUP_NOT_ACTIVE")
    place.status, place.location_enabled = g.GROUP_STATUS_ACTIVE, False
    assert await refused(world.watch(ben, group_id)) == ("FAILED_PRECONDITION", "FEATURE_DISABLED")
    place.location_enabled = True
    world.group.down = True
    assert await refused(world.watch(ben, group_id)) == ("UNAVAILABLE", "UNAVAILABLE")


async def test_only_the_gateway_may_open_a_stream(running, caller):
    world = running
    group_id, [ann, _] = world.group_of()
    async with caller("group-svc") as stub:
        with world.acting(ann):
            assert await refused(stub.WatchLiveLocations(l.WatchLiveLocationsRequest(group_id=group_id))) == (
                "PERMISSION_DENIED", "PEER_NOT_AUTHORIZED")


async def test_a_closed_stream_leaves_nothing_behind(running):
    world = running
    group_id, [ann, ben] = world.group_of()
    session_id = await world.share(ann, group_id)
    await world.publish(ann, group_id, session_id, 1)
    await world.work()
    stream = world.watch(ben, group_id)
    await following(stream)
    hub = world.dependencies.hub
    assert len(hub._viewers) == 1
    stream.cancel()
    async with asyncio.timeout(3):
        while hub._viewers or hub._shown:
            await asyncio.sleep(0.02)


async def test_a_full_house_refuses_viewers_but_never_stopping_or_revoking(running, caller):
    """As many real streams as this server admits. Its own limit of simultaneous calls stays out of reach."""
    world = running
    places = viewer_places(ServiceSettings.max_concurrent_rpcs)
    assert places < ServiceSettings.max_concurrent_rpcs
    group_id, people = world.group_of(places // MAX_PER_ACCOUNT + 2)
    *viewers, ann, late = people
    first, second = await world.share(ann, group_id), await world.share(late, group_id)
    await world.publish(ann, group_id, first, 1)
    await world.work()
    streams = [world.watch(v, group_id) for v in viewers for _ in range(MAX_PER_ACCOUNT)]
    assert len(streams) == places
    async with asyncio.timeout(20):
        await asyncio.gather(*(s.read() for s in streams))
    world.group.down = True  # refused before Group is asked
    assert await refused(world.watch(late, group_id)) == ("RESOURCE_EXHAUSTED", "RESOURCE_EXHAUSTED")
    world.group.down = False
    assert (await world.stop(ann, group_id, first)).status == l.SHARING_STATUS_STOPPED
    async with caller("group-svc") as stub:
        reply = await stub.RevokeSharing(l.RevokeSharingRequest(group_id=group_id, account_id=late))
        assert reply.revoked_count == 1
    assert (await world.session(second)).status == "REVOKED"
    # A closed stream frees its place, and so does one that Group refuses.
    streams.pop().cancel()
    async with asyncio.timeout(3):
        while world.dependencies.hub._taken.total() == places:
            await asyncio.sleep(0.02)
    assert await refused(world.watch(str(uuid.uuid4()), group_id)) == ("PERMISSION_DENIED", "NOT_A_MEMBER")
    last = world.watch(late, group_id)
    async with asyncio.timeout(3):
        while world.dependencies.hub._taken[late] == 0:
            await asyncio.sleep(0.02)
    for stream in (*streams, last):
        stream.cancel()


async def test_one_account_cannot_take_every_place(running):
    world = running
    group_id, [ann, ben] = world.group_of()
    session_id = await world.share(ann, group_id)
    await world.publish(ann, group_id, session_id, 1)
    await world.work()
    streams = [world.watch(ben, group_id) for _ in range(MAX_PER_ACCOUNT)]
    await asyncio.gather(*(following(s) for s in streams))
    assert await refused(world.watch(ben, group_id)) == ("RESOURCE_EXHAUSTED", "RESOURCE_EXHAUSTED")
    other = world.watch(ann, group_id)
    await following(other)
    for stream in (*streams, other):
        stream.cancel()
