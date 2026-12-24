"""Renews sharing leases and ends what is over (CU-072)."""
from __future__ import annotations

import asyncio
import contextvars
import logging
import time
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager

from redis.asyncio import Redis

from . import samples, store
from .live import LiveHub
from .permissions import RENEW_SECONDS, Permissions

SWEEP_SECONDS = 0.5
PINS_SECONDS = 60.0
#: A lease younger than this was just renewed, for example by another replica.
FRESH_SECONDS = 0.3

log = logging.getLogger("location_svc.upkeep")


class Upkeep:
    def __init__(self, sessions: store.Sessions, redis: Redis, permissions: Permissions, hub: LiveHub) -> None:
        self._sessions, self._redis, self._permissions, self._hub = sessions, redis, permissions, hub

    async def announce(self, groups: list[str] | set[str], *, recheck: bool = False) -> None:
        self._hub.changed(groups, recheck=recheck)
        await samples.notify(self._redis, set(groups), recheck=recheck)

    async def renew_leases(self) -> None:
        async with store.transaction(self._sessions) as session:
            started, due = await store.due_leases(session, FRESH_SECONDS)
        if not due:
            return
        decisions = await self._permissions.recheck([(account, group) for _, account, group in due])
        answers = [(session_id, decisions.get((account, group))) for session_id, account, group in due]
        refused = [session_id for session_id, reason in answers if reason]
        ended: list[str] = []
        async with store.transaction(self._sessions) as session:
            await store.renew(session, [session_id for session_id, reason in answers if reason == ""], started)
        if refused:
            async with store.transaction(self._sessions) as session:
                ended = await store.revoke_sessions(session, refused)
        await self.announce(ended)

    async def end_lapsed(self) -> None:
        async with store.transaction(self._sessions) as session:
            ended = await store.end_lapsed(session)
        await self.announce(ended)

    async def delete_pins(self) -> None:
        async with store.transaction(self._sessions) as session:
            await store.delete_expired_pins(session)

    @asynccontextmanager
    async def running(self) -> AsyncIterator[None]:
        # An empty context: this work belongs to no request, user or deadline.
        tasks = [asyncio.create_task(work, context=contextvars.Context()) for work in (
            _every(RENEW_SECONDS, self.renew_leases), _every(SWEEP_SECONDS, self.end_lapsed),
            _every(PINS_SECONDS, self.delete_pins), _forever(self._hub.refresh), _forever(self._hub.renew),
            _forever(self._hub.listen))]
        try:
            yield
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)


async def _every(seconds: float, work: Callable[[], Awaitable[None]]) -> None:
    """Start ``work`` every ``seconds``, or at once if the last one took longer. A failure only waits for the next."""
    failing = False
    while True:
        started = time.monotonic()
        try:
            await work()
            failing = False
        except Exception as error:  # noqa: BLE001 - the leases decide, not this task
            if not failing:
                log.warning("%s failed (%s); it is repeated until it works", getattr(work, "__name__", "work"),
                            type(error).__name__)
            failing = True
        await asyncio.sleep(max(0.0, started + seconds - time.monotonic()))


async def _forever(work: Callable[[], Awaitable[None]]) -> None:
    await _every(1.0, work)
