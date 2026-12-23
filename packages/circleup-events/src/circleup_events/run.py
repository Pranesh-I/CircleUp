"""Runs the event workers next to a service's gRPC server."""
from __future__ import annotations

import asyncio
import datetime as dt
from collections.abc import AsyncIterator, Mapping
from contextlib import asynccontextmanager

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from . import cleanup
from .config import BrokerSettings
from .consumer import Consumer, Handler
from .jobs import JobRunner
from .messaging import Messaging
from .relay import Relay


@asynccontextmanager
async def event_workers(settings: BrokerSettings, messaging: Messaging, sessions: async_sessionmaker[AsyncSession],
                        handlers: Mapping[str, Handler], *, jobs: JobRunner | None = None,
                        keep_sent_events: dt.timedelta | None = None) -> AsyncIterator[None]:
    """Use inside the service's ``lifespan``. The service starts even if the broker is down.

    ``jobs`` runs the service's timed jobs. ``keep_sent_events`` deletes events that were sent longer ago
    than that; without it they are kept. A deleted event can no longer be republished.
    """
    if settings.service != messaging.service:
        raise ValueError("broker settings belong to another service")
    workers = [Relay(messaging, sessions).run(settings)]
    if handlers:
        workers.append(Consumer(messaging, sessions, handlers).run(settings))
    if jobs is not None:
        workers.append(jobs.run())
    if keep_sent_events is not None:
        workers.append(cleanup.run(messaging, sessions, keep_sent_events))
    tasks = [asyncio.create_task(w) for w in workers]
    try:
        yield
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
