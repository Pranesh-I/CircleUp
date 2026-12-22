"""CU-013 in-network checks, run inside a service image by verify-service-images.mjs.

Connects to every domain service by its Compose DNS name as ``api-gateway``
(certificates mounted at /run/secrets) and checks mTLS health, a domain-path
round trip through the workload policy, and plaintext rejection.
"""
from __future__ import annotations

import asyncio
import sys
from pathlib import Path

import grpc
from grpc_health.v1 import health_pb2, health_pb2_grpc

from circleup_grpc import SERVICE_PORTS, TlsMaterial, secure_channel

TIMEOUT = 5


async def check(service: str, tls: TlsMaterial) -> None:
    async with secure_channel(service, tls) as channel:
        health = health_pb2_grpc.HealthStub(channel)
        for name in ("", service):
            response = await health.Check(health_pb2.HealthCheckRequest(service=name), timeout=TIMEOUT)
            assert response.status == health_pb2.HealthCheckResponse.SERVING, f"{service}: {name!r} not serving"
        try:
            await channel.unary_unary(f"/circleup.{service.removesuffix('-svc')}.v1.Probe/None")(b"", timeout=TIMEOUT)
        except grpc.aio.AioRpcError as error:
            # No domain contracts exist yet (CU-016): a verified caller reaches the
            # server and gets UNIMPLEMENTED, not a transport failure.
            assert error.code() == grpc.StatusCode.UNIMPLEMENTED, f"{service}: {error.code()}"
        else:
            raise AssertionError(f"{service}: unexpected domain method")
    print(f"PASS: {service}: mTLS by DNS name {service}:{SERVICE_PORTS[service]}, health SERVING, domain path reachable", flush=True)

    async with grpc.aio.insecure_channel(f"{service}:{SERVICE_PORTS[service]}") as plaintext:
        try:
            await health_pb2_grpc.HealthStub(plaintext).Check(health_pb2.HealthCheckRequest(), timeout=TIMEOUT)
        except grpc.aio.AioRpcError as error:
            assert error.code() == grpc.StatusCode.UNAVAILABLE, f"{service}: plaintext {error.code()}"
        else:
            raise AssertionError(f"{service}: plaintext request accepted")
    print(f"PASS: {service}: plaintext rejected", flush=True)


async def main() -> int:
    tls = TlsMaterial.from_dir(Path("/run/secrets"))
    for service in SERVICE_PORTS:
        await check(service, tls)
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
