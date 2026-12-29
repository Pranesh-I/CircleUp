"""Live in-app notifications for accounts with an open connection (ADR-011).

One query a second for all of them together. It reads committed rows, so it does not matter which replica delivered a
notification.
"""
from __future__ import annotations

import asyncio
import contextlib
import datetime as dt
import logging
import uuid
from collections.abc import AsyncGenerator

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from circleup_grpc import Unavailable

from . import store
from .models import Notification

POLL_SECONDS = 1.0
#: Looks this far back every time, because a delivery becomes visible only a moment after its own time. A client may
#: therefore see again what it has just listed, and recognizes it by its ID.
OVERLAP = dt.timedelta(seconds=10)
#: A client that reads more slowly than this is disconnected. It reconnects and reads the list.
WAITING = 100

log = logging.getLogger("notification_svc.live")


class _Watcher:
    def __init__(self, account_id: str) -> None:
        self.account_id = account_id
        self.queue: asyncio.Queue[Notification] = asyncio.Queue(WAITING)
        self.seen: dict[uuid.UUID, dt.datetime] = {}
        self.overflow = asyncio.Event()

    def offer(self, notification: Notification) -> None:
        if notification.notification_id in self.seen or notification.deliver_time is None:
            return
        self.seen[notification.notification_id] = notification.deliver_time
        try:
            self.queue.put_nowait(notification)
        except asyncio.QueueFull:
            self.overflow.set()

    def forget(self, before: dt.datetime) -> None:
        self.seen = {key: time for key, time in self.seen.items() if time > before}


class LiveFeed:
    def __init__(self, sessions: async_sessionmaker[AsyncSession]) -> None:
        self._sessions = sessions
        self._watchers: set[_Watcher] = set()
        self._task: asyncio.Task[None] | None = None

    async def watch(self, account_id: str) -> AsyncGenerator[Notification]:
        watcher = _Watcher(account_id)
        self._watchers.add(watcher)
        if self._task is None or self._task.done():
            self._task = asyncio.create_task(self._poll())
        overflow = asyncio.ensure_future(watcher.overflow.wait())
        try:
            while True:
                following = asyncio.ensure_future(watcher.queue.get())
                try:
                    await asyncio.wait((following, overflow), return_when=asyncio.FIRST_COMPLETED)
                    if overflow.done():
                        raise Unavailable("Too many notifications are waiting. Connect again")
                    notification = following.result()
                finally:
                    following.cancel()
                if notification.expire_time is None or notification.expire_time > store.now():
                    yield notification
        finally:
            overflow.cancel()
            self._watchers.discard(watcher)

    async def _poll(self) -> None:
        since = store.now() - OVERLAP
        while self._watchers:
            started, watchers = store.now(), list(self._watchers)
            try:
                async with self._sessions() as session:
                    found = await store.delivered_since(session, {w.account_id for w in watchers}, since)
            except Exception as error:  # noqa: BLE001 - a missing database only delays the stream
                log.warning("live notifications interrupted (%s); retrying", type(error).__name__)
            else:
                # Somebody who connects while the database is slow is offered these in the next round.
                since = started - OVERLAP
                for watcher in watchers:
                    for notification in found:
                        if notification.account_id == watcher.account_id:
                            watcher.offer(notification)
                    watcher.forget(since)
            await asyncio.sleep(POLL_SECONDS)

    async def close(self) -> None:
        if self._task:
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._task
