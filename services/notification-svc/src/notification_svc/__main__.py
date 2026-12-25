"""Process entrypoint: `python -m notification_svc`.

The shared platform provides mTLS, workload authorization, health, error
mapping, logging and graceful shutdown.
"""
from __future__ import annotations

import sys

from circleup_db.config import DatabaseConfigurationError
from circleup_grpc import ConfigurationError, run

from . import SERVICE_NAME
from .app import Application

application = Application()
REGISTRARS = (application.register,)
SERVICE_NAMES = ("circleup.notification.v1.NotificationService",)


def main() -> None:
    try:
        run(REGISTRARS, service_names=SERVICE_NAMES, expected_service=SERVICE_NAME, lifespan=application.lifespan)
    except (ConfigurationError, DatabaseConfigurationError) as error:
        print(f"configuration error: {error}", file=sys.stderr, flush=True)
        raise SystemExit(2) from None


if __name__ == "__main__":
    main()
