"""Connects the service to its database, the broker, LiveKit and the other services for as long as the server runs."""
from __future__ import annotations

import logging
from collections.abc import AsyncIterator, Mapping
from contextlib import asynccontextmanager

from grpc import aio
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.call.v1 import call_pb2_grpc
from circleup.common.v1 import events_pb2
from circleup_db import DatabaseSettings, create_engine, session_factory
from circleup_events import BrokerSettings, Handler, JobRunner, event_workers
from circleup_grpc import ServiceSettings, TlsMaterial, secure_channel

from . import erasure
from .config import LiveKitSettings, ring_time
from .models import jobs, messaging
from .outbound import Outbound
from .permissions import Permissions
from .rooms import NoRooms, Rooms
from .service import CallService, Dependencies
from .upkeep import Upkeep

log = logging.getLogger("call_svc.app")


def event_handlers(upkeep: Upkeep) -> Mapping[str, Handler]:
    async def rules_changed(session: AsyncSession, event: events_pb2.DomainEvent) -> None:
        # Only faster than the regular check, which finds the same within a second.
        upkeep.recheck()

    return {"rules_changed": Handler(apply=rules_changed), **erasure.EVENT_HANDLERS}


@asynccontextmanager
async def open_rooms(settings: LiveKitSettings | None) -> AsyncIterator[Rooms]:
    if settings is None:
        log.warning("LiveKit is not configured: nobody can start or join a call")
        yield NoRooms()
        return
    # Here, because only Call's image has LiveKit's SDK: shared tests import every service without it.
    from .livekit_rooms import connect

    async with connect(settings) as rooms:
        yield rooms


class Application:
    def __init__(self) -> None:
        self._dependencies: Dependencies | None = None

    def register(self, server: aio.Server) -> None:
        call_pb2_grpc.add_CallServiceServicer_to_server(CallService(self._dependencies), server)

    @asynccontextmanager
    async def lifespan(self) -> AsyncIterator[None]:
        """Connections are opened on first use, so the service starts while the others are down."""
        livekit, ring = LiveKitSettings.from_env(), ring_time()
        tls, broker = TlsMaterial.from_dir(ServiceSettings.from_env().tls_dir), BrokerSettings.from_env()
        engine = create_engine(DatabaseSettings.from_env())
        engine.sync_engine.hide_parameters = True
        sessions = session_factory(engine)
        try:
            async with (secure_channel("group-svc", tls) as group, secure_channel("notification-svc", tls) as notification,
                        open_rooms(livekit) as rooms):
                permissions = Permissions(group)
                upkeep = Upkeep(sessions, rooms, permissions)
                runner = JobRunner(jobs, sessions, {**Outbound(notification).handlers(), **erasure.JOB_HANDLERS})
                async with event_workers(broker, messaging, sessions, event_handlers(upkeep), jobs=runner), upkeep.running():
                    self._dependencies = Dependencies(sessions, permissions, rooms, upkeep, ring)
                    yield
        finally:
            self._dependencies = None
            await engine.dispose()
