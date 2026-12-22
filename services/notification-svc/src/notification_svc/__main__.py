"""Process entrypoint: `python -m notification_svc` (CU-013 scaffold).

The shared CU-012 platform provides mTLS, workload authorization, health,
error mapping, logging and graceful shutdown. Domain servicers are added to
REGISTRARS / SERVICE_NAMES once their protobuf contracts exist (CU-016), e.g.::

    REGISTRARS = (lambda server: add_FooServicer_to_server(FooServicer(), server),)
    SERVICE_NAMES = ("circleup.foo.v1.FooService",)
"""
from __future__ import annotations

from circleup_grpc import run

from . import SERVICE_NAME

REGISTRARS = ()
SERVICE_NAMES: tuple[str, ...] = ()


def main() -> None:
    run(REGISTRARS, service_names=SERVICE_NAMES, expected_service=SERVICE_NAME)


if __name__ == "__main__":
    main()
