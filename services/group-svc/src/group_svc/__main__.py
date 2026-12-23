"""Process entrypoint: `python -m group_svc`.

The shared platform provides mTLS, workload authorization, health, error
mapping, logging and graceful shutdown.
"""
from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from circleup.group.v1 import group_pb2_grpc
from circleup_db import DatabaseSettings, create_engine, session_factory
from circleup_grpc import run

from . import SERVICE_NAME
from .service import GroupService

service = GroupService()
REGISTRARS = (
    lambda server: group_pb2_grpc.add_GroupServiceServicer_to_server(service, server),
)
SERVICE_NAMES = ("circleup.group.v1.GroupService",)


@asynccontextmanager
async def lifespan() -> AsyncIterator[None]:
    engine = create_engine(DatabaseSettings.from_env())
    service.sessions = session_factory(engine)
    try:
        yield
    finally:
        service.sessions = None
        await engine.dispose()


def main() -> None:
    run(REGISTRARS, service_names=SERVICE_NAMES, expected_service=SERVICE_NAME, lifespan=lifespan)


if __name__ == "__main__":
    main()
