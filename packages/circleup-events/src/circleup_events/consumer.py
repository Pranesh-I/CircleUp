"""Applies each received event exactly once to the service's own database."""
from __future__ import annotations

import asyncio
import logging
import uuid
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass

import aio_pika
import grpc
from google.protobuf.message import DecodeError
from sqlalchemy import exc as sql
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from circleup.common.v1 import events_pb2
from circleup_grpc import Unavailable
from circleup_grpc.context import actor_var, deadline_var, idempotency_key_var
from circleup_grpc.interceptors import valid_request_id
from circleup_grpc.observability import request_id_var

from .config import BrokerSettings
from .contract import EVENT_TYPES, EventType, event_type
from .link import keep_connected
from .messaging import Messaging

PREFETCH = 10
MAX_ATTEMPTS = 6
MAX_DELAY = 60.0

log = logging.getLogger("circleup_events.consumer")
Apply = Callable[[AsyncSession, events_pb2.DomainEvent], Awaitable[None]]


@dataclass(frozen=True)
class Handler:
    """Both functions run inside the transaction that records the event in the inbox.

    They must change only this service's database, for example by publishing further events.
    """

    #: Runs the first time an event arrives.
    apply: Apply
    #: Runs when the same event arrives again, for example to repeat a report. Usually not needed.
    repeat: Apply | None = None


def _temporary(error: Exception) -> bool:
    """Outages are waited out and never use up an event's attempts."""
    if isinstance(error, grpc.aio.AioRpcError):
        return error.code() in (grpc.StatusCode.UNAVAILABLE, grpc.StatusCode.DEADLINE_EXCEEDED)
    return isinstance(error, (sql.OperationalError, sql.InterfaceError, sql.TimeoutError, Unavailable, OSError))


class Consumer:
    def __init__(self, messaging: Messaging, sessions: async_sessionmaker[AsyncSession],
                 handlers: Mapping[str, Handler], *, retry_seconds: float = 1.0) -> None:
        """``handlers`` maps DomainEvent field names, such as ``account_deleted``, to handlers."""
        for name in handlers:
            if name not in EVENT_TYPES or messaging.service not in EVENT_TYPES[name].consumers:
                raise ValueError(f"{messaging.service} does not consume {name}")
        self._messaging, self._sessions, self._handlers = messaging, sessions, dict(handlers)
        self._retry = retry_seconds

    async def process(self, kind: EventType, body: bytes, user_id: str | None) -> bool:
        """Apply one message. False means it can never succeed and belongs in the dead-letter queue."""
        event = events_pb2.DomainEvent()
        try:
            event.ParseFromString(body)
            event_id = uuid.UUID(event.event_id)
        except (DecodeError, ValueError):
            log.error("event rejected: malformed", extra={"routing_key": kind.routing_key})
            return False
        # RabbitMQ checks that user_id is the authenticated user.
        if event_type(event) is not kind or not user_id or event.producer != user_id or user_id not in kind.producers:
            log.error("event rejected: wrong type or producer", extra={"event_id": str(event_id), "peer_workload": user_id})
            return False
        request_id_var.set(event.correlation_id if valid_request_id(event.correlation_id) else uuid.uuid4().hex)
        actor_var.set(None)
        idempotency_key_var.set(None)
        deadline_var.set(None)
        handler, failures, tries = self._handlers[kind.name], 0, 0
        while True:
            try:
                async with self._sessions.begin() as session:
                    new = await session.execute(
                        insert(self._messaging.inbox).values(event_id=event_id, routing_key=kind.routing_key)
                        .on_conflict_do_nothing().returning(self._messaging.inbox.c.event_id))
                    if new.first() is not None:
                        await handler.apply(session, event)
                    elif handler.repeat is not None:
                        await handler.repeat(session, event)
                return True
            except Exception as error:  # noqa: BLE001 - every failure is retried or dead-lettered
                failures += not _temporary(error)
                extra = {"event_id": str(event_id), "error_type": type(error).__name__}
                if failures >= MAX_ATTEMPTS:
                    log.error("event failed; moved to the dead-letter queue", extra=extra)
                    return False
                log.warning("event failed; retrying", extra=extra)
            await asyncio.sleep(min(MAX_DELAY, self._retry * 2**min(tries, 10)))
            tries += 1

    async def run(self, settings: BrokerSettings) -> None:
        """Consume until cancelled. Unfinished events are delivered again."""

        async def work(connection: aio_pika.abc.AbstractConnection, closed: asyncio.Event) -> None:
            channel = await connection.channel()
            channel.close_callbacks.add(lambda *_: closed.set())
            await channel.set_qos(prefetch_count=PREFETCH)
            running: set[asyncio.Task[None]] = set()

            async def receive(kind: EventType, message: aio_pika.abc.AbstractIncomingMessage) -> None:
                if await self.process(kind, message.body, message.user_id):
                    await message.ack()
                else:
                    # The alert. In the text, because the log format drops unknown fields.
                    log.error("message %s moved to dead-letter queue %s.dead", message.message_id,
                              kind.queue(self._messaging.service))
                    await message.reject(requeue=False)

            def start(kind: EventType) -> Callable[[aio_pika.abc.AbstractIncomingMessage], Awaitable[None]]:
                async def accept(message: aio_pika.abc.AbstractIncomingMessage) -> None:
                    task = asyncio.create_task(receive(kind, message))
                    running.add(task)
                    task.add_done_callback(running.discard)

                return accept

            try:
                for name in self._handlers:
                    kind = EVENT_TYPES[name]
                    queue = await channel.get_queue(kind.queue(self._messaging.service), ensure=False)
                    await queue.consume(start(kind))
                await closed.wait()
            finally:
                for task in running:
                    task.cancel()
                await asyncio.gather(*running, return_exceptions=True)

        await keep_connected(settings, work, log)
