"""Live streams (CU-071): who watches, what they may still see, and what has changed.

Every update is read from PostgreSQL after its commit. A message in Redis only says when to read. A stream is
cut when its viewer's lease ends, and a position disappears when its session's lease or time ends, both by this
process's own clock. Neither needs a message, the client, Group, Redis or the database at that moment.
"""
from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import time
import uuid
from collections import Counter
from collections.abc import AsyncGenerator, Iterable, Iterator
from dataclasses import dataclass, field

from redis.asyncio import Redis

from circleup.location.v1 import location_pb2 as l
from circleup_grpc import ResourceExhausted, Unavailable

from . import store
from .permissions import LEASE_SECONDS, LIVE, RENEW_SECONDS, Permissions, denied, unconfirmed
from .samples import CHANNEL
from .values import timestamp

#: Every watched group is read this often, whether or not a message arrived. Twice per lease check, so that a lease
#: that was renewed after one failed check is seen before the old one ends.
REFRESH_SECONDS = 0.5
READ_TIMEOUT = 2.0
#: Live streams of one account in this process, so that one member cannot take every place.
MAX_PER_ACCOUNT = 8

log = logging.getLogger("location_svc.live")
clock = time.monotonic


def viewer_places(max_concurrent_rpcs: int) -> int:
    """Each stream holds one of the server's calls for as long as it is open. A quarter stays free, so that a full
    house never blocks stopping, revoking or sending a position."""
    return max(1, max_concurrent_rpcs * 3 // 4)


@dataclass(eq=False)
class Viewer:
    account_id: str
    group_id: str
    lease_until: float
    denial: str = ""
    wake: asyncio.Event = field(default_factory=asyncio.Event)

    def check(self) -> None:
        if self.denial:
            raise denied(self.denial)
        if clock() >= self.lease_until:
            raise unconfirmed()


@dataclass(frozen=True)
class Shown:
    live: store.Live
    until: float


def message(live: store.Live) -> l.LiveLocation:
    return l.LiveLocation(account_id=live.account_id, session_id=live.session_id, position=live.place.message(),
                          expire_time=timestamp(live.expire_time))


class LiveHub:
    def __init__(self, sessions: store.Sessions, redis: Redis, permissions: Permissions, places: int) -> None:
        self._sessions, self._redis, self._permissions, self._places = sessions, redis, permissions, places
        self._taken: Counter[str] = Counter()
        self._viewers: set[Viewer] = set()
        self._shown: dict[str, dict[str, Shown]] = {}
        self._changed: set[str] = set()
        self._wake, self._recheck, self._reading = asyncio.Event(), asyncio.Event(), asyncio.Lock()

    def changed(self, groups: Iterable[str], *, recheck: bool = False) -> None:
        """Read these groups again now. ``recheck`` also asks Group again about every viewer."""
        self._changed.update(groups)
        self._wake.set()
        if recheck:
            self._recheck.set()

    @contextlib.contextmanager
    def _place(self, account_id: str) -> Iterator[None]:
        """One place from before Group is asked until the stream has ended."""
        if self._taken.total() >= self._places or self._taken[account_id] >= MAX_PER_ACCOUNT:
            raise ResourceExhausted("Too many live maps are open; try again later")
        self._taken[account_id] += 1
        try:
            yield
        finally:
            self._taken[account_id] -= 1
            if not self._taken[account_id]:
                del self._taken[account_id]

    async def watch(self, account_id: str, group_id: str) -> AsyncGenerator[l.WatchLiveLocationsResponse]:
        """The stored positions, then changes, until access ends. A slow client gets the latest state, not a backlog."""
        with self._place(account_id):
            async with contextlib.aclosing(self._watch(account_id, group_id)) as changes:
                async for change in changes:
                    yield change

    async def _watch(self, account_id: str, group_id: str) -> AsyncGenerator[l.WatchLiveLocationsResponse]:
        started = clock()
        await self._permissions.require(account_id, group_id, LIVE)
        viewer = Viewer(account_id, group_id, started + LEASE_SECONDS)
        self._viewers.add(viewer)
        try:
            self._changed.add(group_id)
            await self._read()
            sent: dict[str, int] = {}
            while True:
                viewer.wake.clear()
                viewer.check()
                now = clock()
                shown = {k: v for k, v in self._shown.get(group_id, {}).items() if v.until > now}
                ended = next((k for k in sent if k not in shown), None)
                if ended is not None:
                    del sent[ended]
                    yield l.WatchLiveLocationsResponse(ended_session_id=ended)
                    continue
                # New sessions first, then the one that waited longest, so nobody is starved.
                order = [k for k in shown if k not in sent] + [k for k in sent if sent[k] != shown[k].live.sequence]
                if order:
                    current = shown[order[0]].live
                    sent.pop(order[0], None)
                    sent[order[0]] = current.sequence
                    yield l.WatchLiveLocationsResponse(updated=message(current))
                    continue
                until = min([viewer.lease_until, *(v.until for v in shown.values())])
                with contextlib.suppress(TimeoutError):
                    await asyncio.wait_for(viewer.wake.wait(), max(0.0, until - clock()))
        finally:
            self._viewers.discard(viewer)
            if not any(v.group_id == group_id for v in self._viewers):
                self._shown.pop(group_id, None)

    async def _read(self) -> None:
        """Read the changed groups that somebody watches."""
        async with self._reading:  # one read at a time, so an older one never replaces a newer one
            # A read that began after a group was marked has already served it: viewers who come together share one.
            groups, self._changed = self._changed & {v.group_id for v in self._viewers}, set()
            if not groups:
                return
            started = clock()
            try:
                async with asyncio.timeout(READ_TIMEOUT), store.transaction(self._sessions) as session:
                    rows = await store.positions(session, map(uuid.UUID, groups))
            except BaseException as error:
                self._changed |= groups  # whoever waits for the same group tries again
                if isinstance(error, TimeoutError):
                    raise Unavailable("Location is temporarily unavailable") from None
                raise
            found: dict[str, dict[str, Shown]] = {group: {} for group in groups}
            for live in rows:
                found[live.group_id][live.session_id] = Shown(live, started + live.remaining)
            watched = {v.group_id for v in self._viewers}
            self._shown.update({k: v for k, v in found.items() if k in watched})
        for viewer in self._viewers:
            if viewer.group_id in groups:
                viewer.wake.set()

    async def refresh(self) -> None:
        """Task: read changed groups at once, and all watched groups twice a second."""
        everything = clock()
        while True:
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(self._wake.wait(), max(0.0, everything - clock()))
            self._wake.clear()
            if clock() >= everything:
                self._changed.update(v.group_id for v in self._viewers)
                everything = clock() + REFRESH_SECONDS
            try:
                await self._read()
            except Unavailable:
                log.warning("positions could not be read; they disappear when their lease ends")

    async def renew(self) -> None:
        """Task: ask Group about every viewer each second."""
        while True:
            started = clock()
            self._recheck.clear()
            viewers = list(self._viewers)
            decisions = await self._permissions.recheck(list({(v.account_id, v.group_id) for v in viewers}))
            for viewer in viewers:
                reason = decisions.get((viewer.account_id, viewer.group_id))
                if reason:
                    viewer.denial = viewer.denial or reason
                    viewer.wake.set()
                elif reason == "":
                    viewer.lease_until = max(viewer.lease_until, started + LEASE_SECONDS)
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(self._recheck.wait(), max(0.0, started + RENEW_SECONDS - clock()))

    async def listen(self) -> None:
        """Task: hear about changes that the worker and other processes committed."""
        async with self._redis.pubsub(ignore_subscribe_messages=True) as channel:
            await channel.subscribe(CHANNEL)
            while True:
                if received := await channel.get_message(timeout=1.0):
                    body = json.loads(received["data"])
                    self.changed(body["groups"], recheck=body["recheck"])
