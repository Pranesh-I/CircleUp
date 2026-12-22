"""Process entrypoint: `python -m group_svc`.

The shared platform provides mTLS, workload authorization, health, error
mapping, logging and graceful shutdown.
"""
from __future__ import annotations

from circleup.group.v1 import group_pb2_grpc
from circleup_grpc import run

from . import SERVICE_NAME
from .service import GroupService

REGISTRARS = (
    lambda server: group_pb2_grpc.add_GroupServiceServicer_to_server(GroupService(), server),
)
SERVICE_NAMES = ("circleup.group.v1.GroupService",)


def main() -> None:
    run(REGISTRARS, service_names=SERVICE_NAMES, expected_service=SERVICE_NAME)


if __name__ == "__main__":
    main()
