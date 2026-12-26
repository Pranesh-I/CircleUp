"""Connects the service to its database, Group, object storage and its timed jobs for as long as the server runs."""
from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import TYPE_CHECKING

from grpc import aio
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from circleup.media.v1 import media_pb2_grpc
from circleup_db import DatabaseSettings, create_engine, session_factory
from circleup_events import BrokerSettings, JobRunner, event_workers
from circleup_grpc import ServiceSettings, TlsMaterial, secure_channel

from . import erasure
from .config import StorageSettings
from .group import GroupClient
from .images import ImageReader
from .models import jobs, messaging
from .work import Work

if TYPE_CHECKING:
    from .storage import ObjectStorage


@dataclass(frozen=True)
class Dependencies:
    sessions: async_sessionmaker[AsyncSession]
    group: GroupClient
    storage: ObjectStorage
    images: ImageReader


class Application:
    def __init__(self) -> None:
        self._dependencies: Dependencies | None = None

    def register(self, server: aio.Server) -> None:
        from .service import MediaService

        media_pb2_grpc.add_MediaServiceServicer_to_server(MediaService(self._dependencies), server)

    @asynccontextmanager
    async def lifespan(self) -> AsyncIterator[None]:
        """Connections are opened on first use, so the service starts while its neighbours are down."""
        from .storage import ObjectStorage  # its library is installed for this service only

        storage, images = ObjectStorage(StorageSettings.from_env()), ImageReader()
        broker = BrokerSettings.from_env()
        engine = create_engine(DatabaseSettings.from_env())
        # An unexpected database error is logged. Its parameters can be somebody's caption.
        engine.sync_engine.hide_parameters = True
        sessions = session_factory(engine)
        runner = JobRunner(jobs, sessions, {**Work(storage, images).handlers(), **erasure.JOB_HANDLERS})
        try:
            async with (secure_channel("group-svc", TlsMaterial.from_dir(ServiceSettings.from_env().tls_dir)) as channel,
                        event_workers(broker, messaging, sessions, erasure.EVENT_HANDLERS, jobs=runner)):
                self._dependencies = Dependencies(sessions, GroupClient(channel), storage, images)
                yield
        finally:
            self._dependencies = None
            await engine.dispose()
