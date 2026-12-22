"""Process entrypoint: `python -m event_svc`.

The shared platform provides mTLS, workload authorization, health, error
mapping, logging and graceful shutdown.
"""
from __future__ import annotations

from circleup.event.v1 import event_pb2_grpc
from circleup_grpc import run

from . import SERVICE_NAME
from .service import EventService

REGISTRARS = (
    lambda server: event_pb2_grpc.add_EventServiceServicer_to_server(EventService(), server),
)
SERVICE_NAMES = ("circleup.event.v1.EventService",)


def main() -> None:
    run(REGISTRARS, service_names=SERVICE_NAMES, expected_service=SERVICE_NAME)


if __name__ == "__main__":
    main()
