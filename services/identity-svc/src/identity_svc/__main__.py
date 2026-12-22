"""Process entrypoint: `python -m identity_svc`.

The shared platform provides mTLS, workload authorization, health, error
mapping, logging and graceful shutdown.
"""
from __future__ import annotations

from circleup.identity.v1 import identity_pb2_grpc
from circleup_grpc import run

from . import SERVICE_NAME
from .service import IdentityService

REGISTRARS = (
    lambda server: identity_pb2_grpc.add_IdentityServiceServicer_to_server(IdentityService(), server),
)
SERVICE_NAMES = ("circleup.identity.v1.IdentityService",)


def main() -> None:
    run(REGISTRARS, service_names=SERVICE_NAMES, expected_service=SERVICE_NAME)


if __name__ == "__main__":
    main()
