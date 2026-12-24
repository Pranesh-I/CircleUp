"""Connects the service to its database, Redis and Group for as long as the server runs."""
from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass

from grpc import aio
from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncEngine

from circleup.location.v1 import location_pb2_grpc
from circleup_db import DatabaseSettings, create_engine, session_factory
from circleup_grpc import ServiceSettings, TlsMaterial, secure_channel

from .live import LiveHub, viewer_places
from .permissions import Permissions
from .redis_client import RedisSettings
from .store import Sessions
from .upkeep import Upkeep


@dataclass(frozen=True)
class Dependencies:
    sessions: Sessions
    redis: Redis
    permissions: Permissions
    hub: LiveHub
    upkeep: Upkeep

    @classmethod
    def connect(cls, sessions: Sessions, redis: Redis, group: aio.Channel, *, max_concurrent_rpcs: int) -> Dependencies:
        permissions = Permissions(group)
        hub = LiveHub(sessions, redis, permissions, viewer_places(max_concurrent_rpcs))
        return cls(sessions, redis, permissions, hub, Upkeep(sessions, redis, permissions, hub))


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
        settings = ServiceSettings.from_env()
        engine = location_engine(DatabaseSettings.from_env())
        redis = RedisSettings.from_env().client()
        try:
            async with secure_channel("group-svc", TlsMaterial.from_dir(settings.tls_dir)) as group:
                self._dependencies = Dependencies.connect(
                    session_factory(engine), redis, group, max_concurrent_rpcs=settings.max_concurrent_rpcs)
                async with self._dependencies.upkeep.running():
                    yield
        finally:
            self._dependencies = None
            await redis.aclose()
            await engine.dispose()
