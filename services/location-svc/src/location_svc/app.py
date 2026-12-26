"""Connects the service to its database, Redis, the broker and Group for as long as the server runs."""
from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import TYPE_CHECKING

from grpc import aio
from sqlalchemy.ext.asyncio import AsyncEngine

from circleup.location.v1 import location_pb2_grpc
from circleup_db import DatabaseSettings, create_engine, session_factory
from circleup_events import BrokerSettings, event_workers
from circleup_grpc import ServiceSettings, TlsMaterial, secure_channel

from .erasure import EVENT_HANDLERS
from .models import messaging

if TYPE_CHECKING:
    from .dependencies import Dependencies


def location_engine(settings: DatabaseSettings) -> AsyncEngine:
    engine = create_engine(settings)
    # Errors must not show statement parameters: they can be coordinates.
    engine.sync_engine.hide_parameters = True
    return engine


class Application:
    def __init__(self) -> None:
        self._dependencies: Dependencies | None = None

    def register(self, server: aio.Server) -> None:
        from .service import LocationService

        location_pb2_grpc.add_LocationServiceServicer_to_server(LocationService(self._dependencies), server)

    @asynccontextmanager
    async def lifespan(self) -> AsyncIterator[None]:
        """Connections are opened on first use, so the service starts while the others are down."""
        # Here, because only Location's image has Redis's client: shared tests import every service without it.
        from .dependencies import Dependencies
        from .redis_client import RedisSettings

        settings, broker = ServiceSettings.from_env(), BrokerSettings.from_env()
        engine = location_engine(DatabaseSettings.from_env())
        redis = RedisSettings.from_env().client()
        try:
            async with secure_channel("group-svc", TlsMaterial.from_dir(settings.tls_dir)) as group:
                sessions = session_factory(engine)
                self._dependencies = Dependencies.connect(
                    sessions, redis, group, max_concurrent_rpcs=settings.max_concurrent_rpcs)
                async with (self._dependencies.upkeep.running(),
                            event_workers(broker, messaging, sessions, EVENT_HANDLERS)):
                    yield
        finally:
            self._dependencies = None
            await redis.aclose()
            await engine.dispose()
