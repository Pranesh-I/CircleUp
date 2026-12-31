"""Connects the service to its database, Group, Identity and its timed jobs for as long as the server runs."""
from __future__ import annotations

import logging
import os
import re
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass

from grpc import aio
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from circleup.notification.v1 import notification_pb2_grpc
from circleup_db import DatabaseSettings, create_engine, session_factory
from circleup_events import BrokerSettings, JobRunner, event_workers
from circleup_grpc import ConfigurationError, ServiceSettings, TlsMaterial, secure_channel

from .erasure import EVENT_HANDLERS
from .live import LiveFeed
from .models import jobs, messaging
from .peers import GroupClient, IdentityClient
from .providers import Providers
from .work import Work

log = logging.getLogger("notification_svc.app")

WEB_ORIGIN = "CIRCLEUP_WEB_ORIGIN"


def web_origin() -> str:
    """The website's address for messages, or nothing."""
    origin = os.environ.get(WEB_ORIGIN, "").strip().rstrip("/")
    if origin and not re.fullmatch(r"https://[a-z0-9.-]+(:\d+)?|http://localhost(:\d+)?", origin):
        raise ConfigurationError(f"{WEB_ORIGIN} must be an https address without a path")
    return origin


@dataclass(frozen=True)
class Dependencies:
    sessions: async_sessionmaker[AsyncSession]
    live: LiveFeed
    providers: Providers


class Application:
    def __init__(self, providers: Providers | None = None) -> None:
        #: None: push and email if they are set up, and no SMS until there is an account for it (CU-093).
        self._providers = providers
        self._dependencies: Dependencies | None = None

    def register(self, server: aio.Server) -> None:
        from .service import NotificationService

        notification_pb2_grpc.add_NotificationServiceServicer_to_server(NotificationService(self._dependencies), server)

    @asynccontextmanager
    async def lifespan(self) -> AsyncIterator[None]:
        """Connections are opened on first use, so the service starts while its neighbours are down."""
        from . import fcm, smtp  # fcm needs a package that only this service's image has

        broker = BrokerSettings.from_env()
        providers = self._providers or Providers(push=fcm.from_env(), email=smtp.from_env())
        log.info("push is %s", "on" if providers.push else "off: there is no provider")
        log.info("email is %s", "on" if providers.email else "off: there is no provider")
        web = web_origin()
        engine = create_engine(DatabaseSettings.from_env())
        # An unexpected database error is logged. Its parameters can be an address, a token or a code.
        engine.sync_engine.hide_parameters = True
        sessions, tls = session_factory(engine), TlsMaterial.from_dir(ServiceSettings.from_env().tls_dir)
        live = LiveFeed(sessions)
        try:
            async with secure_channel("group-svc", tls) as group, secure_channel("identity-svc", tls) as identity:
                work = Work(GroupClient(group), IdentityClient(identity), providers, web)
                runner = JobRunner(jobs, sessions, work.handlers())
                async with event_workers(broker, messaging, sessions, EVENT_HANDLERS, jobs=runner):
                    self._dependencies = Dependencies(sessions, live, providers)
                    yield
        finally:
            self._dependencies = None
            await live.close()
            await engine.dispose()
