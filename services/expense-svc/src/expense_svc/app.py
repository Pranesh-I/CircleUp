"""Connects the service to its database, the broker, Group, Identity and Notification for as long as the server runs."""
from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass

from grpc import aio
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from circleup.expense.v1 import expense_pb2_grpc
from circleup_db import DatabaseSettings, create_engine, session_factory
from circleup_events import BrokerSettings, event_workers
from circleup_grpc import ServiceSettings, TlsMaterial, secure_channel

from .erasure import EVENT_HANDLERS
from .models import messaging
from .peers import GroupClient, IdentityClient, NotificationClient


@dataclass(frozen=True)
class Dependencies:
    sessions: async_sessionmaker[AsyncSession]
    group: GroupClient
    identity: IdentityClient
    notification: NotificationClient


class Application:
    def __init__(self) -> None:
        self._dependencies: Dependencies | None = None

    def register(self, server: aio.Server) -> None:
        from .service import ExpenseService

        expense_pb2_grpc.add_ExpenseServiceServicer_to_server(ExpenseService(self._dependencies), server)

    @asynccontextmanager
    async def lifespan(self) -> AsyncIterator[None]:
        """Connections are opened on first use, so the service starts while its neighbours are down."""
        broker = BrokerSettings.from_env()
        engine = create_engine(DatabaseSettings.from_env())
        # An unexpected database error is logged. Its parameters can be somebody's description or amount.
        engine.sync_engine.hide_parameters = True
        sessions, tls = session_factory(engine), TlsMaterial.from_dir(ServiceSettings.from_env().tls_dir)
        try:
            async with (secure_channel("group-svc", tls) as group, secure_channel("identity-svc", tls) as identity,
                        secure_channel("notification-svc", tls) as notification,
                        event_workers(broker, messaging, sessions, EVENT_HANDLERS)):
                self._dependencies = Dependencies(sessions, GroupClient(group), IdentityClient(identity),
                                                  NotificationClient(notification))
                yield
        finally:
            self._dependencies = None
            await engine.dispose()
