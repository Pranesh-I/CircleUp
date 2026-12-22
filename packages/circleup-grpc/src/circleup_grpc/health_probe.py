"""Container health probe: ``python -m circleup_grpc.health_probe``.

Connects to the local server over mTLS using the workload's own certificate,
verifies the server identity and calls ``grpc.health.v1.Health/Check``.
Exit status: 0 SERVING, 1 not serving or unreachable, 2 misconfigured.
Reads the same ``CIRCLEUP_*`` environment as the service.
"""
from __future__ import annotations

import argparse
import asyncio
import sys

import grpc
from grpc_health.v1 import health_pb2, health_pb2_grpc

from .client import secure_channel
from .config import ServiceSettings
from .errors import ConfigurationError
from .tls import TlsMaterial


async def check(settings: ServiceSettings, *, host: str, service: str, timeout: float) -> str:  # noqa: ASYNC109
    tls = TlsMaterial.from_dir(settings.tls_dir)
    async with secure_channel(settings.service_name, tls, host=host, port=settings.port, retries=False) as channel:
        stub = health_pb2_grpc.HealthStub(channel)
        response = await stub.Check(health_pb2.HealthCheckRequest(service=service), timeout=timeout)
    return health_pb2.HealthCheckResponse.ServingStatus.Name(response.status)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--service", default="", help="health service name; default whole server")
    parser.add_argument("--timeout", type=float, default=3.0)
    args = parser.parse_args(argv)
    try:
        settings = ServiceSettings.from_env()
        status = asyncio.run(check(settings, host=args.host, service=args.service, timeout=args.timeout))
    except ConfigurationError as exc:
        print(f"health: misconfigured: {exc}", file=sys.stderr)
        return 2
    except grpc.RpcError as exc:
        print(f"health: {exc.code().name}", file=sys.stderr)
        return 1
    print(f"health: {status}")
    return 0 if status == "SERVING" else 1


if __name__ == "__main__":
    raise SystemExit(main())
