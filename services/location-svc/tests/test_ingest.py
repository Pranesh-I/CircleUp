"""CU-069: what is accepted into the Redis stream."""
from __future__ import annotations

import asyncio
import logging
import uuid

import pytest
from conftest import position

from location_svc import samples
from location_svc.redis_client import RedisSettings


async def waiting(world) -> int:
    return await world.queue.xlen(samples.STREAM)


async def test_a_sample_is_queued_once_and_not_yet_stored(world, fails):
    group_id, [ann, ben] = world.group_of()
    session_id = await world.share(ann, group_id)
    assert await world.publish(ann, group_id, session_id, 5) == 5
    assert await waiting(world) == 1
    assert await world.stored(session_id) is None and await world.live(ben, group_id) == []  # accepted, no more
    assert await world.publish(ann, group_id, session_id, 5, position(1, 1)) == 5
    with fails("ABORTED", "STALE_SEQUENCE"):
        await world.publish(ann, group_id, session_id, 4)
    assert await waiting(world) == 1
    await world.work()
    assert (await world.stored(session_id)).latitude == 10.5  # the first one counts, not its repeat


async def test_simultaneous_repeats_are_queued_once(world):
    group_id, [ann, _] = world.group_of()
    session_id = await world.share(ann, group_id)
    assert await asyncio.gather(*(world.publish(ann, group_id, session_id, 1) for _ in range(8))) == [1] * 8
    assert await waiting(world) == 1


async def test_only_the_owner_of_a_running_session_may_send(world, fails):
    group_id, [ann, ben] = world.group_of()
    session_id = await world.share(ann, group_id)
    with fails("NOT_FOUND"):
        await world.publish(ben, group_id, session_id, 1)
    with fails("NOT_FOUND"):
        await world.publish(ann, str(uuid.uuid4()), session_id, 1)
    for sequence in (0, -1):
        with fails("INVALID_ARGUMENT"):
            await world.publish(ann, group_id, session_id, sequence)
    with fails("INVALID_ARGUMENT"):
        await world.publish(ann, group_id, session_id, 1, position(91, 0))
    with fails("INVALID_ARGUMENT"):  # recorded before this consent
        await world.publish(ann, group_id, session_id, 1, position(age=600))
    await world.stop(ann, group_id, session_id)
    with fails("FAILED_PRECONDITION", "SHARING_ENDED"):
        await world.publish(ann, group_id, session_id, 1)
    assert await waiting(world) == 0


async def test_a_lapsed_lease_refuses_samples_even_before_the_session_is_ended(world, fails):
    group_id, [ann, _] = world.group_of()
    session_id = await world.share(ann, group_id)
    await asyncio.sleep(3.1)  # nobody renews the lease in this test
    assert (await world.session(session_id)).status == "ACTIVE"
    with fails("FAILED_PRECONDITION", "SHARING_ENDED"):
        await world.publish(ann, group_id, session_id, 1)


async def test_acceptance_is_never_claimed_when_redis_is_silent_or_refuses(world, pki, fails, monkeypatch):
    group_id, [ann, _] = world.group_of()
    session_id = await world.share(ann, group_id)
    await world.hold_lease(session_id)
    nowhere = RedisSettings("127.0.0.1", "location-svc", "x", pki["location-svc"] / "ca.crt", port=1).client()
    real = world.dependencies.redis
    object.__setattr__(world.dependencies, "redis", nowhere)
    with fails("UNAVAILABLE"):
        await world.publish(ann, group_id, session_id, 1)
    await nowhere.aclose()

    async def silent(*_):
        await asyncio.sleep(30)

    object.__setattr__(world.dependencies, "redis", real)
    with monkeypatch.context() as patch:
        patch.setattr(samples, "_admit", silent)
        async with asyncio.timeout(4):
            with fails("UNAVAILABLE"):
                await world.publish(ann, group_id, session_id, 1)
    assert await world.publish(ann, group_id, session_id, 1) == 1


async def test_the_memory_of_a_sequence_has_an_expiry_and_no_coordinates(world):
    group_id, [ann, _] = world.group_of()
    session_id = await world.share(ann, group_id)
    await world.publish(ann, group_id, session_id, 3)
    key = f"loc:dedup:{session_id}"
    assert await world.dependencies.redis.get(key) == b"3"
    assert 0 < await world.dependencies.redis.pttl(key) <= 15 * 60 * 1000


async def test_no_log_line_contains_a_coordinate(world, caplog, fails):
    caplog.set_level(logging.DEBUG)
    group_id, [ann, ben] = world.group_of()
    session_id = await world.share(ann, group_id)
    secret = position(12.345678, 98.765432)
    await world.publish(ann, group_id, session_id, 1, secret)
    await world.work()
    assert (await world.live(ben, group_id))[0].position.latitude == 12.345678
    with fails("INVALID_ARGUMENT"):
        await world.publish(ann, group_id, session_id, 2, position(12.345678, 987.65432))
    assert "12.345" not in caplog.text and "98.76" not in caplog.text and "987.6" not in caplog.text


@pytest.mark.parametrize("text", ["", "{}", "[]", "null", '["a","b","c",1,2,3,4,5]',
                                  f'["{uuid.uuid4()}","{uuid.uuid4()}","a",1,91,0,0,0]',
                                  f'["{uuid.uuid4()}","{uuid.uuid4()}","a",0,1,1,1,1]',
                                  f'["{uuid.uuid4()}","{uuid.uuid4()}","a",1,NaN,1,1,1]'])
def test_anything_else_in_the_queue_is_not_a_sample(text):
    with pytest.raises(ValueError, match="not a sample"):
        samples.decode(text)
