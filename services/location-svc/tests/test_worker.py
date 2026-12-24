"""CU-070: from the stream to PostgreSQL, then the confirmation."""
from __future__ import annotations

import asyncio
import json
import time

import pytest
from conftest import position
from sqlalchemy.exc import OperationalError

from circleup_grpc import Unavailable
from location_svc import store
from location_svc.samples import CHANNEL, GROUP, STREAM
from location_svc.worker import Worker


async def open_entries(world) -> int:
    return (await world.queue.xpending(STREAM, GROUP))["pending"]


async def test_the_newest_sample_is_stored_then_confirmed_and_trimmed(world):
    group_id, [ann, ben] = world.group_of()
    first, second = await world.share(ann, group_id), await world.share(ben, group_id)
    for n in (1, 2, 3):
        await world.publish(ann, group_id, first, n, position(n, n))
    await world.publish(ben, group_id, second, 1, position(50, 50))
    assert await world.work() == 4
    row = await world.stored(first)
    assert (row.sequence, row.latitude, row.longitude) == (3, 3, 3)
    assert (await world.stored(second)).latitude == 50
    assert await open_entries(world) == 0 and await world.queue.xlen(STREAM) == 0


async def test_nothing_is_confirmed_unless_postgresql_committed(world, monkeypatch):
    group_id, [ann, _] = world.group_of()
    session_id = await world.share(ann, group_id)
    await world.publish(ann, group_id, session_id, 1)
    real = store.store

    async def fail_late(session, found):
        await real(session, found)
        raise OperationalError("COMMIT", {}, Exception("gone"))

    with monkeypatch.context() as patch:
        patch.setattr(store, "store", fail_late)
        with pytest.raises(Unavailable):
            await world.worker.step(20)
    assert await world.stored(session_id) is None
    assert await open_entries(world) == 1 and await world.queue.xlen(STREAM) == 1
    assert await world.work() == 1
    assert (await world.stored(session_id)).sequence == 1


async def test_trimming_never_passes_an_open_or_undelivered_entry(world):
    group_id, [ann, ben] = world.group_of()
    first, second = await world.share(ann, group_id), await world.share(ben, group_id)
    await world.publish(ann, group_id, first, 1)
    # Another worker took this entry and is still busy with it.
    await world.queue.xreadgroup(GROUP, "busy", {STREAM: ">"})
    await world.publish(ben, group_id, second, 1)
    patient = Worker(world.queue, world.sessions, claim_idle_ms=60_000)
    assert await patient.step(20) == 1
    assert (await world.stored(second)).sequence == 1
    assert await world.queue.xlen(STREAM) == 2 and await open_entries(world) == 1
    await world.publish(ben, group_id, second, 2)
    await patient.trim()
    assert await world.queue.xlen(STREAM) == 3
    assert await world.work() == 2
    assert await world.queue.xlen(STREAM) == 0


async def test_an_entry_that_is_no_sample_does_not_stop_the_others(world, caplog):
    group_id, [ann, _] = world.group_of()
    session_id = await world.share(ann, group_id)
    await world.dependencies.redis.xadd(STREAM, {"sample": "[1.2345]"})
    await world.dependencies.redis.xadd(STREAM, {"other": "x"})
    await world.publish(ann, group_id, session_id, 1)
    assert await world.work() == 3
    assert (await world.stored(session_id)).sequence == 1
    assert "2 queue entries are not samples" in caplog.text and "1.2345" not in caplog.text


async def test_the_change_is_announced_after_the_commit_and_without_coordinates(world):
    group_id, [ann, _] = world.group_of()
    session_id = await world.share(ann, group_id)
    async with world.dependencies.redis.pubsub(ignore_subscribe_messages=True) as channel:
        await channel.subscribe(CHANNEL)
        await channel.get_message(timeout=1)
        await world.publish(ann, group_id, session_id, 1)
        await world.work()
        async with asyncio.timeout(3):
            while not (message := await channel.get_message(timeout=1)):
                pass
    assert json.loads(message["data"]) == {"groups": [group_id], "recheck": False}


async def test_a_lost_consumer_group_is_created_again(world):
    group_id, [ann, _] = world.group_of()
    session_id = await world.share(ann, group_id)
    await world.queue.delete(STREAM)
    await world.publish(ann, group_id, session_id, 1)
    task = asyncio.create_task(world.worker.consume())
    try:
        async with asyncio.timeout(5):
            while await world.stored(session_id) is None:
                await asyncio.sleep(0.05)
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)


async def test_samples_that_could_not_be_stored_in_time_are_removed_with_a_warning(world, monkeypatch, caplog):
    group_id, [ann, _] = world.group_of()
    session_id = await world.share(ann, group_id)
    await world.publish(ann, group_id, session_id, 1, position(12.345678, 98.765432))
    await world.worker.rewrite()
    assert await world.queue.xlen(STREAM) == 1 and "removed" not in caplog.text
    monkeypatch.setattr("location_svc.worker.RETENTION_SECONDS", -5)  # as if it had waited for 45 minutes
    async with asyncio.timeout(20):
        while True:  # Redis refuses a second rewrite while one runs
            try:
                await world.worker.rewrite()
                break
            except Exception as error:  # noqa: BLE001
                assert "rewrit" in str(error).lower()
                await asyncio.sleep(0.2)
    assert await world.queue.xlen(STREAM) == 0
    assert caplog.text.count("removed 1 accepted samples") == 1
    assert not any(secret in caplog.text for secret in ("12.345", "98.765", session_id, group_id, ann))


async def test_a_thousand_sharers_fit_in_the_time_between_two_samples(world):
    """1,000 sharers every 5 seconds are 200 samples per second. One transaction takes up to 100."""
    group_id, people = world.group_of(100)
    ids = await asyncio.gather(*(world.share(p, group_id) for p in people[:20]))
    await world.hold_lease(*ids)
    for n in range(1, 11):
        await asyncio.gather(*(world.publish(p, group_id, i, n) for p, i in zip(people, ids, strict=False)))
    started = time.monotonic()
    assert await world.work() == 200
    assert time.monotonic() - started < 1
