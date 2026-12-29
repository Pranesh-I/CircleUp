"""Outbox and inbox tables of one service, and how a transaction writes to them."""
from __future__ import annotations

import datetime as dt
import uuid
from typing import Any

from google.protobuf.message import Message
from sqlalchemy import Column, DateTime, Index, Integer, LargeBinary, MetaData, Table, Text, Uuid, delete, func, update
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.common.v1 import events_pb2
from circleup_grpc.observability import request_id_var

from .contract import EVENT_TYPES


class Messaging:
    """Adds the ``outbox`` and ``inbox`` tables to a service's metadata."""

    def __init__(self, metadata: MetaData) -> None:
        if not metadata.schema:
            raise ValueError("metadata must have the service's schema")
        self.service = metadata.schema.replace("_", "-")
        now = func.now()
        self.outbox = Table(
            "outbox", metadata,
            Column("event_id", Uuid, primary_key=True),
            Column("routing_key", Text, nullable=False),
            Column("body", LargeBinary, nullable=False),
            Column("create_time", DateTime(timezone=True), nullable=False, server_default=now),
            Column("next_attempt_time", DateTime(timezone=True), nullable=False, server_default=now),
            Column("attempts", Integer, nullable=False, server_default="0"),
            Column("publish_time", DateTime(timezone=True)),
        )
        Index(None, self.outbox.c.next_attempt_time, postgresql_where=self.outbox.c.publish_time.is_(None))
        self.inbox = Table(
            "inbox", metadata,
            Column("event_id", Uuid, primary_key=True),
            Column("routing_key", Text, nullable=False),
            Column("receive_time", DateTime(timezone=True), nullable=False, server_default=now),
        )

    async def publish(self, session: AsyncSession, payload: Message) -> str:
        """Record ``payload`` for delivery. It is sent only if ``session`` commits. Returns the event ID."""
        kind = next((t for t in EVENT_TYPES.values() if t.message == payload.DESCRIPTOR.name), None)
        if kind is None or self.service not in kind.producers:
            raise ValueError(f"{self.service} may not publish {payload.DESCRIPTOR.name}")
        event_id = uuid.uuid4()
        fields: dict[str, Any] = {kind.name: payload}
        event = events_pb2.DomainEvent(event_id=str(event_id), producer=self.service,
                                       correlation_id=request_id_var.get() or "", **fields)
        event.occur_time.FromDatetime(dt.datetime.now(dt.timezone.utc))
        await session.execute(self.outbox.insert().values(
            event_id=event_id, routing_key=kind.routing_key, body=event.SerializeToString()))
        return str(event_id)

    async def republish(self, session: AsyncSession, event_id: str) -> bool:
        """Send a recorded event again with the same ID. False if it is no longer recorded."""
        table = self.outbox
        result = await session.execute(update(table).where(table.c.event_id == uuid.UUID(event_id)).values(
            publish_time=None, attempts=0, next_attempt_time=func.now()).returning(table.c.event_id))
        return result.first() is not None

    async def prune(self, session: AsyncSession, before: dt.datetime) -> None:
        """Delete events that were sent before ``before``. Unsent events and the inbox are kept."""
        await session.execute(delete(self.outbox).where(self.outbox.c.publish_time < before))
