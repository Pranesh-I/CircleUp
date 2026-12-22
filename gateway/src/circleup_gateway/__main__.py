"""Process entrypoint: ``python -m circleup_gateway``."""
from __future__ import annotations

import sys

import uvicorn

from circleup_grpc import ConfigurationError, TlsMaterial, secure_channel
from circleup_grpc.observability import configure_logging
from circleup_grpc.tracing import configure_tracing

from . import SERVICE_NAME
from .app import create_app
from .backends import Backends
from .config import GatewaySettings


def main() -> None:
    try:
        settings = GatewaySettings.from_env()
        tls = TlsMaterial.from_dir(settings.tls_dir)
    except ConfigurationError as exc:
        print(f"configuration error: {exc}", file=sys.stderr, flush=True)
        raise SystemExit(2) from None
    configure_logging(SERVICE_NAME, settings.log_level)
    configure_tracing(SERVICE_NAME)
    uvicorn.run(
        create_app(settings, Backends(lambda service: secure_channel(service, tls))),
        host=settings.host,
        port=settings.port,
        ssl_certfile=settings.tls_dir / "tls.crt",
        ssl_keyfile=settings.tls_dir / "tls.key",
        log_config=None,
        access_log=False,
        server_header=False,
        proxy_headers=False,
        timeout_graceful_shutdown=10,
    )


if __name__ == "__main__":
    main()
