"""Process entrypoint: `python -m identity_svc`.

The shared platform provides mTLS, workload authorization, health, error
mapping, logging and graceful shutdown.
"""
from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from circleup.identity.v1 import identity_pb2_grpc
from circleup_db import DatabaseSettings, create_engine, session_factory
from circleup_events import BrokerSettings, JobRunner, event_workers
from circleup_grpc import PrincipalSigner, ServiceSettings, TlsMaterial, run, secure_channel

from . import SERVICE_NAME
from .config import IdentitySettings
from .deletion import Deletions
from .models import jobs, messaging
from .revocations import Revocations
from .runtime import GrpcGroup, GrpcMessages, Runtime
from .service import IdentityService

service = IdentityService()
REGISTRARS = (
    lambda server: identity_pb2_grpc.add_IdentityServiceServicer_to_server(service, server),
)
SERVICE_NAMES = ("circleup.identity.v1.IdentityService",)


@asynccontextmanager
async def lifespan() -> AsyncIterator[None]:
    from .cognito import CognitoTokens  # its JWT library is installed for this service only

    settings = IdentitySettings.from_env()
    if not settings.issuer:
        logging.getLogger("identity_svc").warning("COGNITO_ISSUER is not set; every sign-in will be refused")
    tls = TlsMaterial.from_dir(ServiceSettings.from_env().tls_dir)
    engine = create_engine(DatabaseSettings.from_env())
    sessions, deletions = session_factory(engine), Deletions()
    try:
        async with (secure_channel("group-svc", tls) as group, secure_channel("notification-svc", tls) as notification,
                    secure_channel("location-svc", tls) as location, secure_channel("call-svc", tls) as call,
                    event_workers(BrokerSettings.from_env(), messaging, sessions, deletions.event_handlers(),
                                  jobs=JobRunner(jobs, sessions, {**Revocations(location, call).handlers(),
                                                                  **deletions.job_handlers()}))):
            service.runtime = Runtime(sessions, CognitoTokens(settings), PrincipalSigner(tls), GrpcGroup(group),
                                      GrpcMessages(notification), settings)
            yield
    finally:
        service.runtime = None
        await engine.dispose()


def main() -> None:
    run(REGISTRARS, service_names=SERVICE_NAMES, expected_service=SERVICE_NAME, lifespan=lifespan)


if __name__ == "__main__":
    main()
