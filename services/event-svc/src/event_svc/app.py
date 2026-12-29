"""Connects the service to its database, Group, Notification, Call and its timed jobs for as long as the server runs."""
from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass

from grpc import aio
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from circleup.event.v1 import event_pb2_grpc
from circleup_db import DatabaseSettings, create_engine, session_factory
from circleup_events import BrokerSettings, JobRunner, event_workers
from circleup_grpc import ServiceSettings, TlsMaterial, secure_channel

from .erasure import EVENT_HANDLERS
from .group import GroupClient
from .models import jobs, messaging
from .outbound import Outbound
from .schedule import Schedule


@dataclass(frozen=True)
class Dependencies:
    sessions: async_sessionmaker[AsyncSession]
    group: GroupClient
    outbound: Outbound


class Application:
    def __init__(self) -> None:
        self._dependencies: Dependencies | None = None

    def register(self, server: aio.Server) -> None:
        from .service import EventService

        event_pb2_grpc.add_EventServiceServicer_to_server(EventService(self._dependencies), server)

    @asynccontextmanager
    async def lifespan(self) -> AsyncIterator[None]:
        """Connections are opened on first use, so the service starts while the others are down."""
        tls, broker = TlsMaterial.from_dir(ServiceSettings.from_env().tls_dir), BrokerSettings.from_env()
        engine = create_engine(DatabaseSettings.from_env())
        # An unexpected database error is logged. Its parameters can be an event's text or place.
        engine.sync_engine.hide_parameters = True
        sessions = session_factory(engine)
        try:
            async with (secure_channel("group-svc", tls) as to_group, secure_channel("notification-svc", tls) as notification,
                        secure_channel("call-svc", tls) as call):
                group, outbound = GroupClient(to_group), Outbound(notification, call)
                runner = JobRunner(jobs, sessions, {**outbound.handlers(), **Schedule(group, outbound).handlers()})
                async with event_workers(broker, messaging, sessions, EVENT_HANDLERS, jobs=runner):
                    self._dependencies = Dependencies(sessions, group, outbound)
                    yield
        finally:
            self._dependencies = None
            await engine.dispose()
