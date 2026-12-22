"""Process entrypoint: `python -m location_svc`.

The shared platform provides mTLS, workload authorization, health, error
mapping, logging and graceful shutdown.
"""
from __future__ import annotations

from circleup.location.v1 import location_pb2_grpc
from circleup_grpc import run

from . import SERVICE_NAME
from .service import LocationService

REGISTRARS = (
    lambda server: location_pb2_grpc.add_LocationServiceServicer_to_server(LocationService(), server),
)
SERVICE_NAMES = ("circleup.location.v1.LocationService",)


def main() -> None:
    run(REGISTRARS, service_names=SERVICE_NAMES, expected_service=SERVICE_NAME)


if __name__ == "__main__":
    main()
