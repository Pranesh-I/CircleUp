"""Connects the service to its database, Group, Identity and its timed jobs for as long as the server runs."""
from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass

from grpc import aio
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from circleup.notification.v1 import notification_pb2_grpc
from circleup_db import DatabaseSettings, create_engine, session_factory
from circleup_events import BrokerSettings, JobRunner, event_workers
from circleup_grpc import ServiceSettings, TlsMaterial, secure_channel

from .live import LiveFeed
from .models import jobs, messaging
from .peers import GroupClient, IdentityClient
from .providers import Providers
from .work import Work


@dataclass(frozen=True)
class Dependencies:
    sessions: async_sessionmaker[AsyncSession]
    live: LiveFeed
    providers: Providers


class Application:
    def __init__(self, providers: Providers | None = None) -> None:
        #: None at all until there are provider accounts (CU-093 and CU-094 are blocked on them).
        self._providers = providers or Providers()
        self._dependencies: Dependencies | None = None

    def register(self, server: aio.Server) -> None:
        from .service import NotificationService

        notification_pb2_grpc.add_NotificationServiceServicer_to_server(NotificationService(self._dependencies), server)

    @asynccontextmanager
    async def lifespan(self) -> AsyncIterator[None]:
        """Connections are opened on first use, so the service starts while its neighbours are down."""
        broker = BrokerSettings.from_env()
        engine = create_engine(DatabaseSettings.from_env())
        # An unexpected database error is logged. Its parameters can be an address, a token or a code.
        engine.sync_engine.hide_parameters = True
        sessions, tls = session_factory(engine), TlsMaterial.from_dir(ServiceSettings.from_env().tls_dir)
        live = LiveFeed(sessions)
        try:
            async with secure_channel("group-svc", tls) as group, secure_channel("identity-svc", tls) as identity:
                work = Work(GroupClient(group), IdentityClient(identity), self._providers)
                async with event_workers(broker, messaging, sessions, {}, jobs=JobRunner(jobs, sessions, work.handlers())):
                    self._dependencies = Dependencies(sessions, live, self._providers)
                    yield
        finally:
            self._dependencies = None
            await live.close()
            await engine.dispose()
