"""Connects the service to its database, the broker and the other services for as long as the server runs."""
from __future__ import annotations

import datetime as dt
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass

from grpc import aio
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from circleup.group.v1 import group_pb2_grpc
from circleup_db import DatabaseSettings, create_engine, session_factory
from circleup_events import BrokerSettings, JobRunner, event_workers
from circleup_grpc import ServiceSettings, TlsMaterial, secure_channel

from . import audit
from .identity import IdentityClient
from .invitations import DEFAULT_LIFETIME, Limits, lifetime_from_env, limits_from_env
from .models import jobs, messaging
from .outbound import Outbound
from .rules import RuleSource, StoredRules
from .store import Store
from .succession import Succession


@dataclass(frozen=True)
class Dependencies:
    sessions: async_sessionmaker[AsyncSession]
    identity: IdentityClient
    rules: RuleSource
    invitation_lifetime: dt.timedelta = DEFAULT_LIFETIME
    invitation_limits: Limits = Limits()


class Application:
    def __init__(self) -> None:
        self._dependencies: Dependencies | None = None

    def register(self, server: aio.Server) -> None:
        from .service import GroupService

        group_pb2_grpc.add_GroupServiceServicer_to_server(GroupService(self._dependencies), server)

    @asynccontextmanager
    async def lifespan(self) -> AsyncIterator[None]:
        """Connections are opened on first use, so the service starts while the others are down."""
        lifetime, limits = lifetime_from_env(), limits_from_env()
        tls, broker = TlsMaterial.from_dir(ServiceSettings.from_env().tls_dir), BrokerSettings.from_env()
        engine = create_engine(DatabaseSettings.from_env())
        # An unexpected database error is logged. Its parameters can be somebody's contact reference.
        engine.sync_engine.hide_parameters = True
        sessions = session_factory(engine)
        try:
            async with (secure_channel("identity-svc", tls) as to_identity,
                        secure_channel("notification-svc", tls) as notification,
                        secure_channel("location-svc", tls) as location, secure_channel("call-svc", tls) as call):
                identity, rules = IdentityClient(to_identity), StoredRules()
                succession = Succession(Store(rules), identity)
                runner = JobRunner(jobs, sessions, {**Outbound(notification, location, call, identity).handlers(),
                                                    **succession.job_handlers()})
                handlers = {**succession.event_handlers(), **audit.EVENT_HANDLERS}
                async with event_workers(broker, messaging, sessions, handlers, jobs=runner):
                    self._dependencies = Dependencies(sessions, identity, rules, lifetime, limits)
                    yield
        finally:
            self._dependencies = None
            await engine.dispose()
