"""Process entrypoint: `python -m notification_svc`.

The shared platform provides mTLS, workload authorization, health, error
mapping, logging and graceful shutdown.
"""
from __future__ import annotations

from circleup.notification.v1 import notification_pb2_grpc
from circleup_grpc import run

from . import SERVICE_NAME
from .service import NotificationService

REGISTRARS = (
    lambda server: notification_pb2_grpc.add_NotificationServiceServicer_to_server(NotificationService(), server),
)
SERVICE_NAMES = ("circleup.notification.v1.NotificationService",)


def main() -> None:
    run(REGISTRARS, service_names=SERVICE_NAMES, expected_service=SERVICE_NAME)


if __name__ == "__main__":
    main()
