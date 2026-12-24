"""CU-074: an accepted sample survives a worker that is killed, and is stored exactly once.

The worker runs as its real program, in a process of its own, and is killed with SIGKILL.
"""
from __future__ import annotations

import asyncio
import os
import signal
import sys
from contextlib import asynccontextmanager

import pytest
from conftest import position, redis_environment

from location_svc.samples import GROUP, STREAM

pytestmark = pytest.mark.skipif(sys.platform == "win32", reason="needs SIGKILL")

START = "import sys; from location_svc import worker; worker.Worker.__init__.__kwdefaults__['claim_idle_ms'] = 300; "
RUN = "sys.exit(worker.main())"
KILL = ("import os, signal; from redis.asyncio import Redis; from location_svc import store; "
        "kill = lambda *a, **k: os.kill(os.getpid(), signal.SIGKILL); ")
#: PostgreSQL has committed, Redis has not heard of it.
BEFORE_ACK = KILL + "Redis.xack = kill; "
#: The entry is taken, nothing is stored yet.
BEFORE_COMMIT = KILL + "store.store = kill; "


@pytest.fixture
def program(world, database, tmp_path):
    """``async with program(code) as process``: the worker program, with ``code`` run before it."""
    (tmp_path / "db").write_text(database.app.password)
    environment = dict(os.environ, **redis_environment("location-worker"), CIRCLEUP_DB_HOST=database.app.host,
                       CIRCLEUP_DB_PORT=str(database.app.port), CIRCLEUP_DB_NAME=database.app.name,
                       CIRCLEUP_DB_USER=database.app.user, CIRCLEUP_DB_SCHEMA=database.app.schema,
                       CIRCLEUP_DB_PASSWORD_FILE=str(tmp_path / "db"))

    @asynccontextmanager
    async def run(code: str = ""):
        process = await asyncio.create_subprocess_exec(sys.executable, "-c", START + code + RUN, env=environment,
                                                       stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT)
        try:
            yield process
        finally:
            if process.returncode is None:
                process.kill()
            await process.wait()

    return run


async def until(condition, seconds: float = 15):
    async with asyncio.timeout(seconds):
        while not await condition():
            await asyncio.sleep(0.05)


async def started(process) -> bytes:
    """Wait for the program itself: loading Python's modules can take many seconds on a busy computer."""
    output = b""
    async with asyncio.timeout(60):
        while b"location worker started" not in output:
            line = await process.stdout.readline()
            assert line, output.decode()
            output += line
    return output


async def open_entries(world) -> int:
    return (await world.queue.xpending(STREAM, GROUP))["pending"]


async def shared(world, samples: int = 3):
    group_id, [ann, ben] = world.group_of()
    session_id = await world.share(ann, group_id)
    await world.hold_lease(session_id)
    for n in range(1, samples + 1):
        await world.publish(ann, group_id, session_id, n, position(n, n))
    return group_id, ann, ben, session_id


async def test_killed_between_commit_and_ack(world, program):
    group_id, ann, ben, session_id = await shared(world)
    async with program(BEFORE_ACK) as process:
        assert await asyncio.wait_for(process.wait(), 60) == -signal.SIGKILL
    # Committed, but Redis still has the entries as open.
    first = await world.stored(session_id)
    assert first.sequence == 3
    assert await open_entries(world) == 3 and await world.queue.xlen(STREAM) == 3
    async with program() as process:
        await started(process)

        async def done():
            return await open_entries(world) == 0 and await world.queue.xlen(STREAM) == 0
        await until(done)
    # Reading them again changed nothing, not even the time of storing.
    again = await world.stored(session_id)
    assert (again.sequence, again.latitude, again.store_time) == (3, 3, first.store_time)


async def test_killed_before_the_commit(world, program):
    group_id, ann, ben, session_id = await shared(world)
    async with program(BEFORE_COMMIT) as process:
        assert await asyncio.wait_for(process.wait(), 60) == -signal.SIGKILL
    assert await world.stored(session_id) is None
    assert await open_entries(world) == 3
    async with program() as process:
        await started(process)

        async def stored():
            return (row := await world.stored(session_id)) is not None and row.sequence == 3
        await until(stored)


async def test_a_session_stopped_after_the_kill_stays_stopped(world, program):
    group_id, ann, ben, session_id = await shared(world)
    async with program(BEFORE_ACK) as process:
        await asyncio.wait_for(process.wait(), 60)
    await world.stop(ann, group_id, session_id)
    async with program() as process:
        await started(process)

        async def done():
            return await world.queue.xlen(STREAM) == 0
        await until(done)
    assert await world.stored(session_id) is None
    assert await world.live(ben, group_id) == []


async def test_the_program_stops_cleanly_and_logs_no_coordinates(world, program):
    group_id, ann, ben, session_id = await shared(world, samples=0)
    await world.publish(ann, group_id, session_id, 1, position(12.345678, 98.765432))
    async with program() as process:
        output = await started(process)

        async def stored():
            return await world.stored(session_id) is not None
        await until(stored)
        process.send_signal(signal.SIGTERM)
        output += (await asyncio.wait_for(process.communicate(), 10))[0]
    assert process.returncode == 0
    assert b"12.345" not in output and b"98.765" not in output


async def test_a_missing_setting_is_one_clear_line():
    process = await asyncio.create_subprocess_exec(
        sys.executable, "-m", "location_svc.worker", stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
        env={k: v for k, v in os.environ.items() if not k.startswith("CIRCLEUP_")})
    _, error = await process.communicate()
    assert process.returncode == 2
    assert error.startswith(b"configuration error: ") and error.count(b"\n") == 1
