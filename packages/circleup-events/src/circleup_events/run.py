"""Runs the relay and the consumer next to a service's gRPC server."""
from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator, Mapping
from contextlib import asynccontextmanager

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from .config import BrokerSettings
from .consumer import Consumer, Handler
from .messaging import Messaging
from .relay import Relay


@asynccontextmanager
async def event_workers(settings: BrokerSettings, messaging: Messaging, sessions: async_sessionmaker[AsyncSession],
                        handlers: Mapping[str, Handler]) -> AsyncIterator[None]:
    """Use inside the service's ``lifespan``. The service starts even if the broker is down."""
    if settings.service != messaging.service:
        raise ValueError("broker settings belong to another service")
    workers = [Relay(messaging, sessions).run(settings)]
    if handlers:
        workers.append(Consumer(messaging, sessions, handlers).run(settings))
    tasks = [asyncio.create_task(w) for w in workers]
    try:
        yield
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
