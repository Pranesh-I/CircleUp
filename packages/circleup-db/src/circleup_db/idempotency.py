"""Runs a change at most once per ``Idempotency-Key`` (CU-051). See docs/api-contracts.md."""
from __future__ import annotations

import datetime as dt
import hashlib
from collections.abc import Awaitable, Callable
from typing import TypeVar

from google.protobuf.message import Message
from sqlalchemy import Column, DateTime, Index, LargeBinary, MetaData, Table, Text, delete, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from circleup_grpc import Conflict, current_actor
from circleup_grpc.context import idempotency_key_var

Response = TypeVar("Response", bound=Message)


class IdempotencyKeys:
    """Adds the ``idempotency_key`` table to a service's metadata. The service adds its migration."""

    def __init__(self, metadata: MetaData) -> None:
        if not metadata.schema:
            raise ValueError("metadata must have the service's schema")
        self.table = Table(
            "idempotency_key", metadata,
            Column("account_id", Text, primary_key=True),
            Column("operation", Text, primary_key=True),
            # Empty for an operation outside a group. A primary key cannot contain NULL.
            Column("group_id", Text, primary_key=True),
            Column("key", Text, primary_key=True),
            Column("request_hash", LargeBinary, nullable=False),
            Column("response", LargeBinary, nullable=False),
            Column("create_time", DateTime(timezone=True), nullable=False, server_default=func.now()),
        )
        Index(None, self.table.c.create_time)

    async def run(self, session: AsyncSession, request: Message, response_type: type[Response],
                  change: Callable[[], Awaitable[Response]], *, group_id: str = "") -> Response:
        """Return what ``change`` returns, or the stored response if this call was already made.

        ``change`` must write through ``session``: its work and the key commit or roll back together.
        A call without a key simply runs ``change``; the contract decides where a key is required.

        Check the caller's permission before this, not inside ``change``: a repeated call skips ``change``
        and must still be refused once the caller has lost access. Do not use it for a response that contains
        a secret, such as an invitation code, because the response is stored.
        """
        key = idempotency_key_var.get()
        if key is None:
            return await change()
        table = self.table
        # Every method has its own request message, so its name identifies the operation.
        mine = {"account_id": current_actor().account_id, "operation": request.DESCRIPTOR.full_name,
                "group_id": group_id, "key": key}
        digest = hashlib.sha256(request.SerializeToString(deterministic=True)).digest()
        same = [table.c[name] == value for name, value in mine.items()]
        # The savepoint also undoes a failed attempt if the caller catches the error and commits.
        async with session.begin_nested():
            # Waits for a transaction that is using the same key, and claims the key if that one fails.
            claimed = await session.execute(
                insert(table).values(**mine, request_hash=digest, response=b"")
                .on_conflict_do_nothing().returning(table.c.key))
            if claimed.first() is not None:
                response = await change()
                await session.execute(update(table).where(*same).values(
                    response=response.SerializeToString(deterministic=True)))
                return response
        stored = (await session.execute(select(table.c.request_hash, table.c.response).where(*same))).one()
        if stored.request_hash != digest:
            raise Conflict("This idempotency key was already used for a different request",
                           reason="IDEMPOTENCY_KEY_REUSED")
        return response_type.FromString(stored.response)

    async def forget(self, session: AsyncSession, account_id: str) -> None:
        """Delete an account's keys and stored responses, when the account's data is erased."""
        await session.execute(delete(self.table).where(self.table.c.account_id == account_id))

    async def prune(self, session: AsyncSession, before: dt.datetime) -> None:
        """Delete keys first used before ``before``. A later repeat of such a call runs again."""
        await session.execute(delete(self.table).where(self.table.c.create_time < before))
