"""Timed jobs as rows in the service's own database (CU-052, ADR-013). See docs/domain-events.md."""
from __future__ import annotations

import asyncio
import datetime as dt
import logging
import uuid
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass
from typing import Any

from sqlalchemy import (
    Column,
    DateTime,
    Index,
    Integer,
    MetaData,
    Table,
    Text,
    UniqueConstraint,
    Uuid,
    delete,
    func,
    select,
    update,
)
from sqlalchemy.dialects.postgresql import JSONB, insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from circleup_grpc.context import actor_var, deadline_var, idempotency_key_var
from circleup_grpc.observability import request_id_var

POLL_SECONDS = 1.0
#: Jobs that one service process runs at the same time. Each one holds a database connection.
WORKERS = 2
#: Below the 30 seconds after which the database ends an idle transaction.
HANDLER_TIMEOUT = 20.0
FIRST_DELAY = 5
MAX_DELAY = 3600
#: From this failure on, each one is logged as an error. The job is still retried.
ALERT_ATTEMPTS = 6

log = logging.getLogger("circleup_events.jobs")


@dataclass(frozen=True)
class Job:
    #: Stays the same on every retry. Send it as the idempotency key of a call to another service.
    job_id: str
    name: str
    key: str
    due_time: dt.datetime
    payload: dict[str, Any]
    #: Failures so far.
    attempts: int


#: Runs in the transaction that marks the job as finished, so its database changes happen exactly once.
JobHandler = Callable[[AsyncSession, Job], Awaitable[None]]


class Jobs:
    """Adds the ``job`` table to a service's metadata. The service adds its migration."""

    def __init__(self, metadata: MetaData) -> None:
        if not metadata.schema:
            raise ValueError("metadata must have the service's schema")
        now = func.now()
        self.table = Table(
            "job", metadata,
            Column("job_id", Uuid, primary_key=True),
            Column("name", Text, nullable=False),
            Column("key", Text, nullable=False),
            Column("payload", JSONB, nullable=False),
            Column("due_time", DateTime(timezone=True), nullable=False),
            Column("next_attempt_time", DateTime(timezone=True), nullable=False),
            Column("attempts", Integer, nullable=False, server_default="0"),
            Column("create_time", DateTime(timezone=True), nullable=False, server_default=now),
            Column("finish_time", DateTime(timezone=True)),
            UniqueConstraint("name", "key"),
        )
        Index(None, self.table.c.next_attempt_time, postgresql_where=self.table.c.finish_time.is_(None))

    async def schedule(self, session: AsyncSession, name: str, key: str, due_time: dt.datetime,
                       payload: Mapping[str, Any] | None = None) -> bool:
        """Run job ``name`` once at ``due_time``, if ``session`` commits.

        ``key`` identifies the job among those with this name. Scheduling it again moves the waiting job and
        replaces its payload. A job that already ran does not run again, and False is returned: use a new key
        for a new occurrence. Put IDs in ``payload``, not personal data.
        """
        if due_time.tzinfo is None:
            raise ValueError("due_time needs a time zone")
        table, changes = self.table, {"payload": dict(payload or {}), "due_time": due_time,
                                      "next_attempt_time": due_time, "attempts": 0}
        result = await session.execute(
            insert(table).values(job_id=uuid.uuid4(), name=name, key=key, **changes)
            .on_conflict_do_update(index_elements=[table.c.name, table.c.key], set_=changes,
                                   where=table.c.finish_time.is_(None))
            .returning(table.c.job_id))
        return result.first() is not None

    async def cancel(self, session: AsyncSession, name: str, key: str) -> bool:
        """Remove a waiting job. False if there is none, for example because it already ran."""
        table = self.table
        result = await session.execute(delete(table).where(
            table.c.name == name, table.c.key == key, table.c.finish_time.is_(None)).returning(table.c.job_id))
        return result.first() is not None

    async def prune(self, session: AsyncSession, before: dt.datetime) -> None:
        """Delete jobs that finished before ``before``. Their keys can then be scheduled again."""
        await session.execute(delete(self.table).where(self.table.c.finish_time < before))


class JobRunner:
    """Runs due jobs. Every replica of a service may have one; a lock gives each job to one of them."""

    def __init__(self, jobs: Jobs, sessions: async_sessionmaker[AsyncSession], handlers: Mapping[str, JobHandler]) -> None:
        self._table, self._sessions, self._handlers = jobs.table, sessions, dict(handlers)

    async def run_next(self) -> bool:
        """Run one due job. False if none is due. A failed job stays and is retried later."""
        table, job = self._table, None
        try:
            async with self._sessions.begin() as session:
                row = (await session.execute(
                    select(table).where(table.c.finish_time.is_(None), table.c.next_attempt_time <= func.now(),
                                        table.c.name.in_(self._handlers))
                    .order_by(table.c.next_attempt_time).limit(1).with_for_update(skip_locked=True))).first()
                if row is None:
                    return False
                job = Job(str(row.job_id), row.name, row.key, row.due_time, row.payload, row.attempts)
                request_id_var.set(uuid.uuid4().hex)
                for variable in (actor_var, idempotency_key_var, deadline_var):
                    variable.set(None)
                async with asyncio.timeout(HANDLER_TIMEOUT):
                    await self._handlers[job.name](session, job)
                # Not now(), which is when this transaction began.
                await session.execute(update(table).where(table.c.job_id == row.job_id).values(
                    finish_time=func.clock_timestamp()))
        except Exception as error:  # noqa: BLE001 - a job is never lost, whatever its handler does
            if job is None:
                raise
            await self._postpone(job, error)
        return True

    async def _postpone(self, job: Job, error: Exception) -> None:
        # In the text, because the log format drops unknown fields. The error's type only: its message can
        # contain statement parameters.
        log.log(logging.ERROR if job.attempts + 1 >= ALERT_ATTEMPTS else logging.WARNING,
                "job %s %s failed %d times (%s); it is retried later", job.name, job.job_id, job.attempts + 1,
                type(error).__name__)
        table, delay = self._table, dt.timedelta(seconds=min(MAX_DELAY, FIRST_DELAY * 2**min(job.attempts, 10)))
        async with self._sessions.begin() as session:
            # No effect if the job was moved, cancelled, or run by another replica in the meantime.
            await session.execute(update(table).where(
                table.c.job_id == uuid.UUID(job.job_id), table.c.finish_time.is_(None),
                table.c.attempts == job.attempts, table.c.due_time == job.due_time,
            ).values(attempts=job.attempts + 1, next_attempt_time=func.now() + delay))

    async def run(self) -> None:
        """Run due jobs until cancelled. A job that is interrupted runs again after the restart."""

        async def work() -> None:
            while True:
                try:
                    while await self.run_next():
                        pass
                except Exception as error:  # noqa: BLE001 - a missing database only delays jobs
                    log.warning("job worker interrupted (%s); retrying", type(error).__name__)
                await asyncio.sleep(POLL_SECONDS)

        await asyncio.gather(*(work() for _ in range(WORKERS)))
