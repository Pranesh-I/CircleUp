"""Process entrypoint of location-worker: ``python -m location_svc.worker`` (CU-070).

Takes accepted samples from the Redis stream, commits the newest of each session to PostgreSQL, and only then
confirms and trims them. A worker that dies in between leaves the entry open: another one claims it, and storing
it again changes nothing.
"""
from __future__ import annotations

import asyncio
import contextlib
import logging
import os
import signal
import sys
import time
from collections.abc import Awaitable, Callable
from typing import Any

from redis.asyncio import Redis
from redis.exceptions import RedisError, ResponseError

from circleup_db import DatabaseSettings, session_factory
from circleup_db.config import DatabaseConfigurationError
from circleup_grpc import ConfigurationError, Unavailable
from circleup_grpc.observability import configure_logging

from . import store
from .app import location_engine
from .redis_client import RedisSettings
from .samples import GROUP, STREAM, decode, notify

NAME = "location-worker"
#: One name for all workers, because the worker may not delete a consumer. An open entry is claimed by its age.
CONSUMER = "worker"
BATCH = 100
#: Below the client's timeout for an answer (redis_client.COMMAND_TIMEOUT).
BLOCK_MS = 1000
#: An entry open for longer than this belongs to a worker that died or failed. A transaction is far shorter.
CLAIM_IDLE_MS = 10_000
STORE_TIMEOUT = 5.0
RETRY_SECONDS = 1.0
REWRITE_SECONDS = 600.0
#: Older samples are removed even if they could not be stored: coordinates must be gone within an hour, including
#: the next rewrite of Redis's file. After such a long outage every one of them is out of date.
RETENTION_SECONDS = 45 * 60

log = logging.getLogger("location_svc.worker")
Entries = list[tuple[str, dict[str, str]]]


def text(value: Any) -> str:
    return value.decode() if isinstance(value, bytes) else str(value)


def parsed(entries: Any) -> Entries:
    return [(text(i), {text(k): text(v) for k, v in (fields or {}).items()}) for i, fields in entries]


class Worker:
    def __init__(self, redis: Redis, sessions: store.Sessions, *, claim_idle_ms: int = CLAIM_IDLE_MS) -> None:
        self._redis, self._sessions, self._claim_idle_ms = redis, sessions, claim_idle_ms

    async def prepare(self) -> None:
        """Create the consumer group. It starts with the first entry, so nothing accepted earlier is missed."""
        try:
            await self._redis.xgroup_create(STREAM, GROUP, id="0", mkstream=True)
        except ResponseError as error:
            if "BUSYGROUP" not in str(error):
                raise

    async def step(self, block_ms: int = BLOCK_MS) -> int:
        """Store one batch: first what another worker left open, then new entries. Returns how many were confirmed."""
        entries = await self._claimed() or await self._new(block_ms)
        if not entries:
            return 0
        found, unreadable = [], 0
        for _, fields in entries:
            try:
                found.append(decode(fields.get("sample", "")))
            except ValueError:
                unreadable += 1
        if unreadable:
            log.error("%d queue entries are not samples; they are dropped", unreadable)
        async with asyncio.timeout(STORE_TIMEOUT):
            async with store.transaction(self._sessions) as session:
                changed = await store.store(session, found)
        # Committed. From here on nothing can be lost, only repeated.
        await self._redis.xack(STREAM, GROUP, *(entry_id for entry_id, _ in entries))
        await notify(self._redis, changed)
        await self.trim()
        return len(entries)

    async def _claimed(self) -> Entries:
        reply = await self._redis.xautoclaim(STREAM, GROUP, CONSUMER, self._claim_idle_ms, count=BATCH)
        if reply[1]:
            log.warning("claimed %d entries that were left open", len(reply[1]))
        return parsed(reply[1])

    async def _new(self, block_ms: int) -> Entries:
        reply = await self._redis.xreadgroup(GROUP, CONSUMER, {STREAM: ">"}, count=BATCH, block=block_ms)
        return parsed([entry for _, entries in reply or [] for entry in entries])

    async def trim(self) -> None:
        """Delete confirmed entries: all before the oldest open one, never beyond what was delivered."""
        groups = await self._redis.xinfo_groups(STREAM)
        delivered = next(text(g["last-delivered-id"]) for g in groups if text(g["name"]) == GROUP)
        pending = await self._redis.xpending(STREAM, GROUP)  # after ``delivered``: what is open by now counts
        milliseconds, _, number = delivered.partition("-")
        limit = f"{milliseconds}-{int(number) + 1}"
        if pending["pending"]:
            limit = min(limit, text(pending["min"]), key=lambda i: tuple(map(int, i.split("-"))))
        await self._redis.xtrim(STREAM, minid=limit, approximate=False)

    async def rewrite(self) -> None:
        """Remove what is too old to keep, then have Redis write a file without the removed samples."""
        oldest = int((time.time() - RETENTION_SECONDS) * 1000)
        # Confirmed samples are trimmed after each batch, so these were accepted but not stored.
        if lost := await self._redis.xtrim(STREAM, minid=str(oldest), approximate=False):
            log.warning("removed %d accepted samples that could not be stored within %d minutes", lost, RETENTION_SECONDS // 60)
        await self._redis.bgrewriteaof()

    async def consume(self) -> None:
        while True:
            try:
                await self.prepare()
                while True:
                    await self.step()
            except (RedisError, Unavailable, OSError, TimeoutError) as error:
                # Includes a consumer group that is gone because Redis lost its data.
                log.warning("samples wait (%s); trying again", type(error).__name__)
                await asyncio.sleep(RETRY_SECONDS)

    async def rewrite_regularly(self) -> None:
        while True:
            try:
                await self.rewrite()
                await asyncio.sleep(REWRITE_SECONDS)
            except (RedisError, OSError) as error:
                log.warning("Redis did not rewrite its file (%s); trying again", type(error).__name__)
                await asyncio.sleep(60)


async def _until_stopped(*work: Callable[[], Awaitable[None]]) -> None:
    stop, loop = asyncio.Event(), asyncio.get_running_loop()
    for name in (signal.SIGTERM, signal.SIGINT):
        with contextlib.suppress(NotImplementedError):  # Windows
            loop.add_signal_handler(name, stop.set)
    tasks = [asyncio.ensure_future(run()) for run in work]
    waiting = asyncio.ensure_future(stop.wait())
    try:
        done, _ = await asyncio.wait([*tasks, waiting], return_when=asyncio.FIRST_COMPLETED)
        for task in done - {waiting}:
            task.result()  # an unexpected error ends the process; Compose starts it again
    finally:
        for task in (*tasks, waiting):
            task.cancel()
        await asyncio.gather(*tasks, waiting, return_exceptions=True)


async def _serve(database: DatabaseSettings, redis: RedisSettings) -> None:
    engine, client = location_engine(database), redis.client()
    worker = Worker(client, session_factory(engine))
    try:
        log.info("location worker started")
        await _until_stopped(worker.consume, worker.rewrite_regularly)
    finally:
        await client.aclose()
        await engine.dispose()


def main() -> int:
    configure_logging(NAME, os.environ.get("CIRCLEUP_LOG_LEVEL", "INFO"))
    try:
        settings = DatabaseSettings.from_env(), RedisSettings.from_env()
    except (ConfigurationError, DatabaseConfigurationError) as error:
        print(f"configuration error: {error}", file=sys.stderr, flush=True)
        return 2
    asyncio.run(_serve(*settings))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
