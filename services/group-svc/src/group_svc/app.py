"""Connects the service to its database and to Identity for as long as the server runs."""
from __future__ import annotations

import datetime as dt
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass

from grpc import aio
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from circleup.group.v1 import group_pb2_grpc
from circleup_db import DatabaseSettings, create_engine, session_factory
from circleup_grpc import ServiceSettings, TlsMaterial, secure_channel

from .identity import IdentityClient
from .invitations import DEFAULT_LIFETIME, lifetime_from_env
from .rules import DefaultRules, RuleSource


@dataclass(frozen=True)
class Dependencies:
    sessions: async_sessionmaker[AsyncSession]
    identity: IdentityClient
    rules: RuleSource
    invitation_lifetime: dt.timedelta = DEFAULT_LIFETIME


class Application:
    def __init__(self) -> None:
        self._dependencies: Dependencies | None = None

    def register(self, server: aio.Server) -> None:
        from .service import GroupService

        group_pb2_grpc.add_GroupServiceServicer_to_server(GroupService(self._dependencies), server)

    @asynccontextmanager
    async def lifespan(self) -> AsyncIterator[None]:
        """Both connections are opened on first use, so the service starts while they are down."""
        lifetime = lifetime_from_env()
        engine = create_engine(DatabaseSettings.from_env())
        try:
            async with secure_channel("identity-svc", TlsMaterial.from_dir(ServiceSettings.from_env().tls_dir)) as channel:
                self._dependencies = Dependencies(session_factory(engine), IdentityClient(channel), DefaultRules(), lifetime)
                yield
        finally:
            self._dependencies = None
            await engine.dispose()
