"""Sends outbox rows to RabbitMQ and marks them sent once the broker confirms them."""
from __future__ import annotations

import asyncio
import datetime as dt
import logging
from collections.abc import Awaitable, Callable
from typing import Any

import aio_pika
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from .config import BrokerSettings
from .contract import EXCHANGE
from .link import keep_connected
from .messaging import Messaging

POLL_SECONDS = 0.5
BATCH = 50
PUBLISH_TIMEOUT = 5.0
MAX_DELAY = 60

log = logging.getLogger("circleup_events.relay")
Send = Callable[[str, str, bytes], Awaitable[None]]


class Relay:
    def __init__(self, messaging: Messaging, sessions: async_sessionmaker[AsyncSession]) -> None:
        self._messaging, self._sessions = messaging, sessions

    async def flush(self, send: Send) -> int:
        """Send one batch of due events. Several relays may run at once. Returns how many were due."""
        table = self._messaging.outbox
        async with self._sessions.begin() as session:
            rows = (await session.execute(
                select(table).where(table.c.publish_time.is_(None), table.c.next_attempt_time <= func.now())
                .order_by(table.c.create_time).limit(BATCH).with_for_update(skip_locked=True))).all()
            results = await asyncio.gather(
                *(send(str(row.event_id), row.routing_key, row.body) for row in rows), return_exceptions=True)
            for row, result in zip(rows, results, strict=True):
                values: dict[str, Any] = {"publish_time": func.now()}
                if isinstance(result, BaseException):
                    if not isinstance(result, Exception):
                        raise result
                    delay = dt.timedelta(seconds=min(MAX_DELAY, 2**min(row.attempts, 10)))
                    values = {"attempts": row.attempts + 1, "next_attempt_time": func.now() + delay}
                    log.warning("event not confirmed; it stays in the outbox",
                                extra={"event_id": str(row.event_id), "error_type": type(result).__name__})
                await session.execute(update(table).where(table.c.event_id == row.event_id).values(**values))
        return len(rows)

    async def run(self, settings: BrokerSettings) -> None:
        """Relay until cancelled. A missing broker or database only delays events."""

        async def work(connection: aio_pika.abc.AbstractConnection, closed: asyncio.Event) -> None:
            channel = await connection.channel(publisher_confirms=True, on_return_raises=True)
            channel.close_callbacks.add(lambda *_: closed.set())
            exchange = await channel.get_exchange(EXCHANGE, ensure=False)

            async def send(event_id: str, routing_key: str, body: bytes) -> None:
                message = aio_pika.Message(
                    body, message_id=event_id, user_id=settings.service, content_type="application/x-protobuf",
                    delivery_mode=aio_pika.DeliveryMode.PERSISTENT)
                # mandatory: an event without a queue is an error, not a silent loss.
                await exchange.publish(message, routing_key, mandatory=True, timeout=PUBLISH_TIMEOUT)

            while not closed.is_set():
                if await self.flush(send) < BATCH:
                    await asyncio.sleep(POLL_SECONDS)

        await keep_connected(settings, work, log)
