"""Renews seat leases, ends what is over and gets people out of LiveKit (CU-105).

The database decides who may be in a room. LiveKit is brought in line with it: after every change, and once a second
by comparing its rooms and people with the open seats. No step depends on a message, a webhook or the client.
"""
from __future__ import annotations

import asyncio
import contextvars
import datetime as dt
import logging
import time
import uuid
from collections import defaultdict
from collections.abc import AsyncIterator, Awaitable, Callable, Coroutine, Iterable
from contextlib import asynccontextmanager

from sqlalchemy.ext.asyncio import AsyncSession

from circleup_grpc import ServiceError

from . import store
from .permissions import RENEW_SECONDS, Permissions
from .rooms import Rooms, RoomsError, call_of, identity, room_name, seat_of

#: How soon a lease or time limit that ran out is noticed.
SWEEP_SECONDS = 0.25
COMPARE_SECONDS = 1.0
FORGET_SECONDS = 600.0
#: Tries to remove one person before the whole room is closed.
REMOVE_TRIES = 2
#: Between tries to close a room that LiveKit did not confirm.
CLOSE_AGAIN_SECONDS = 1.0
#: A lease younger than this was just renewed, for example by another replica.
FRESH_SECONDS = 0.3
#: Rooms that LiveKit is asked about at the same time.
PARALLEL = 20
#: Calls changed at the same time. The service has seven database connections, and requests need some of them.
WRITERS = 4

log = logging.getLogger("call_svc.upkeep")


class Upkeep:
    def __init__(self, sessions: store.Sessions, rooms: Rooms, permissions: Permissions) -> None:
        self._sessions, self._rooms, self._permissions = sessions, rooms, permissions
        self._recheck = asyncio.Event()
        self._changed = asyncio.Event()
        self._work: dict[object, asyncio.Task[None]] = {}
        self._unconfirmed: set[uuid.UUID] = set()

    # Signals. They only make things happen sooner.

    def recheck(self) -> None:
        """Ask Group about every seat now, for example because rules changed."""
        self._recheck.set()

    def changed(self) -> None:
        """A seat or call may have ended: get people out now."""
        self._changed.set()

    def look_at(self, call_id: uuid.UUID) -> None:
        """Compare this call's room with its seats now."""
        self._start(("look", call_id), self._look(call_id))

    # Leases

    async def renew_leases(self) -> None:
        self._recheck.clear()
        async with store.transaction(self._sessions) as session:
            started, due = await store.due_leases(session, FRESH_SECONDS)
        if not due:
            return
        answers = await self._permissions.recheck([(seat.account_id, seat.group_id) for seat in due])
        new_limits = {seat.call_id: found for seat in due
                      if (found := answers.limits.get(seat.group_id)) and found != seat.limits}
        refused: dict[uuid.UUID, set[uuid.UUID]] = defaultdict(set)
        allowed = []
        for seat in due:
            reason = answers.reasons.get((seat.account_id, seat.group_id))
            if reason:
                refused[seat.call_id].add(seat.seat_id)
            elif reason == "" and seat.group_id in answers.limits:
                allowed.append(seat.seat_id)
        # First, because the others must not wait for a call that is locked.
        async with store.transaction(self._sessions) as session:
            await store.renew(session, allowed, started)
        try:
            await self._each(refused, lambda session, call_id: store.refuse(session, call_id, refused[call_id]))
            await self._each(new_limits, lambda session, call_id: store.limit(session, call_id, new_limits[call_id]))
        finally:
            if refused or new_limits:
                self.changed()

    async def _each(self, calls: Iterable[uuid.UUID],
                    change: Callable[[AsyncSession, uuid.UUID], Awaitable[None]]) -> None:
        """Change several calls, each in its own transaction. One that is blocked or fails does not hold up the others."""
        limit = asyncio.Semaphore(WRITERS)

        async def one(call_id: uuid.UUID) -> None:
            async with limit, store.transaction(self._sessions) as session:
                await change(session, call_id)

        results = await asyncio.gather(*map(one, calls), return_exceptions=True)
        failed = [result for result in results if isinstance(result, BaseException)]
        for error in failed:
            if not isinstance(error, ServiceError):
                raise error
        if failed:
            log.warning("%d calls could not be changed; it is repeated", len(failed))

    # Ending and cutting

    async def sweep(self) -> None:
        """End what is over, then start to cut whatever LiveKit has not confirmed."""
        self._changed.clear()
        async with store.transaction(self._sessions) as session:
            await store.end_leases(session)
        # Leases first: LiveKit is told about them before anything else is done.
        await self._cut_all()
        async with store.transaction(self._sessions) as session:
            overdue = await store.overdue(session)
        if overdue:
            await self._each(overdue, store.end_overdue)
            await self._cut_all()

    async def _cut_all(self) -> None:
        async with store.transaction(self._sessions) as session:
            seats, calls = await store.to_cut(session)
        for call_id, seat_id, account_id in seats:
            self._start(seat_id, self._cut(call_id, seat_id, account_id))
        for call_id in calls:
            self._start(call_id, self._close(call_id))

    async def _cut(self, call_id: uuid.UUID, seat_id: uuid.UUID, account_id: str) -> None:
        room = room_name(call_id)
        for _ in range(REMOVE_TRIES):
            try:
                await self._rooms.remove(room, identity(account_id, seat_id))
            except RoomsError as error:
                log.warning("LiveKit did not confirm a removal from call %s (%s)", call_id, error)
                continue
            async with store.transaction(self._sessions) as session:
                await store.seat_cut(session, seat_id)
            return
        log.error("ALERT: LiveKit does not confirm that somebody was removed from call %s; closing the room", call_id)
        # LiveKit first: this must not wait for the database.
        with_room_closed = await self._try_close(call_id)
        async with store.transaction(self._sessions) as session:
            await store.give_up(session, call_id)
            if with_room_closed:
                await store.room_closed(session, call_id)

    async def _try_close(self, call_id: uuid.UUID) -> bool:
        try:
            await self._rooms.close(room_name(call_id))
        except RoomsError as error:
            if call_id not in self._unconfirmed:
                self._unconfirmed.add(call_id)
                log.error("ALERT: LiveKit does not confirm that the room of call %s is closed (%s); this is repeated "
                          "until it does", call_id, error)
            return False
        if call_id in self._unconfirmed:
            self._unconfirmed.discard(call_id)
            log.warning("the room of call %s is closed now", call_id)
        return True

    async def _close(self, call_id: uuid.UUID) -> None:
        if not await self._try_close(call_id):
            await asyncio.sleep(CLOSE_AGAIN_SECONDS)  # the sweep starts the next try after this
            return
        async with store.transaction(self._sessions) as session:
            await store.room_closed(session, call_id)

    # Comparing with LiveKit

    async def compare(self) -> None:
        """Remove everybody without an open seat, close rooms without an open call and note who is there."""
        async with store.transaction(self._sessions) as session:
            since = await store.database_time(session)
        listed = {call_id for room in await self._rooms.rooms() if (call_id := call_of(room))}
        async with store.transaction(self._sessions) as session:
            ours = await store.open_calls(session)
            strays = listed - ours - await store.open_calls(session, listed - ours)
        for call_id in strays:
            log.warning("closing the room of call %s, which is not open", call_id)
            self._start(("stray", call_id), self._drop(call_id))
        limit = asyncio.Semaphore(PARALLEL)

        async def look(call_id: uuid.UUID) -> tuple[uuid.UUID, set[str] | None]:
            async with limit:
                try:
                    return call_id, await self._rooms.participants(room_name(call_id))
                except RoomsError:
                    return call_id, None  # unknown, so nothing is concluded for this room

        found = dict(await asyncio.gather(*map(look, listed & ours)))
        # LiveKit does not have the rooms of the other calls, for example after its restart.
        await self._note({call_id: names for call_id in ours if (names := found.get(call_id, set())) is not None}, since)

    async def _drop(self, call_id: uuid.UUID) -> None:
        await self._try_close(call_id)

    async def _look(self, call_id: uuid.UUID) -> None:
        async with store.transaction(self._sessions) as session:
            is_open = bool(await store.open_calls(session, [call_id]))
        if is_open:
            await self.compare_room(call_id)
        else:
            await self._drop(call_id)

    async def compare_room(self, call_id: uuid.UUID) -> None:
        async with store.transaction(self._sessions) as session:
            since = await store.database_time(session)
        await self._note({call_id: await self._rooms.participants(room_name(call_id))}, since)

    async def _note(self, present: dict[uuid.UUID, set[str]], since: dt.datetime) -> None:
        """Note who is there, in one transaction for all rooms, and remove everybody without an open seat."""
        if not present:
            return
        async with store.transaction(self._sessions) as session:
            # Read after LiveKit was asked, so a person who came in between is known.
            seats = await store.observed(session, {call_id: {s for name in names if (s := seat_of(name))}
                                                   for call_id, names in present.items()}, since)
        for call_id, names in present.items():
            for name in names:
                if seat_of(name) not in seats:
                    log.warning("removing somebody without a seat from call %s", call_id)
                    self._start((call_id, name), self._throw_out(call_id, name))

    async def _throw_out(self, call_id: uuid.UUID, name: str) -> None:
        # The next comparison tries again if this fails.
        await self._rooms.remove(room_name(call_id), name)

    # Running

    async def forget(self) -> None:
        async with store.transaction(self._sessions) as session:
            await store.forget_events(session)

    def _start(self, key: object, work: Coroutine[None, None, None]) -> None:
        """Run ``work`` in the background unless the same is still running."""
        if key in self._work:
            work.close()
            return

        async def run() -> None:
            try:
                await work
            except (ServiceError, RoomsError) as error:
                log.warning("could not bring LiveKit in line (%s); it is repeated", type(error).__name__)
            except Exception:
                log.exception("bringing LiveKit in line failed; it is repeated")
            finally:
                self._work.pop(key, None)

        # An empty context: this work belongs to no request, user or deadline.
        self._work[key] = asyncio.create_task(run(), context=contextvars.Context())

    async def settle(self) -> None:
        """Wait for the background work that is running now."""
        while self._work:
            await asyncio.gather(*self._work.values(), return_exceptions=True)

    @asynccontextmanager
    async def running(self) -> AsyncIterator[None]:
        tasks = [asyncio.create_task(work, context=contextvars.Context()) for work in (
            _every(RENEW_SECONDS, self.renew_leases, self._recheck), _every(SWEEP_SECONDS, self.sweep, self._changed),
            _every(COMPARE_SECONDS, self.compare), _every(FORGET_SECONDS, self.forget))]
        try:
            yield
        finally:
            tasks += self._work.values()
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)


async def _every(seconds: float, work: Callable[[], Awaitable[None]], signal: asyncio.Event | None = None) -> None:
    """Start ``work`` every ``seconds``, or sooner after ``signal``. A failure only waits for the next time."""
    failing, signal = False, signal or asyncio.Event()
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
        try:
            # Never without a pause, however often somebody signals.
            await asyncio.sleep(0.02)
            async with asyncio.timeout(max(0.0, started + seconds - time.monotonic())):
                await signal.wait()
        except TimeoutError:
            pass
