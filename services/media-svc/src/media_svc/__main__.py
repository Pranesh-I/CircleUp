"""Process entrypoint: `python -m media_svc`.

The shared platform provides mTLS, workload authorization, health, error
mapping, logging and graceful shutdown.
"""
from __future__ import annotations

from circleup.media.v1 import media_pb2_grpc
from circleup_grpc import run

from . import SERVICE_NAME
from .service import MediaService

REGISTRARS = (
    lambda server: media_pb2_grpc.add_MediaServiceServicer_to_server(MediaService(), server),
)
SERVICE_NAMES = ("circleup.media.v1.MediaService",)


def main() -> None:
    run(REGISTRARS, service_names=SERVICE_NAMES, expected_service=SERVICE_NAME)


if __name__ == "__main__":
    main()
