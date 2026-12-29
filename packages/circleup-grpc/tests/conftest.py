"""Fixtures: the shared disposable PKI and a running test server."""
from __future__ import annotations

import grpc
import pytest
from grpc import aio

from circleup_grpc import GrpcService, ServiceSettings, TlsMaterial

from .probe_service import register_probe

pytest_plugins = ["circleup_grpc.testing"]
SERVER = "group-svc"


@pytest.fixture
def settings(pki) -> ServiceSettings:
    return ServiceSettings(
        service_name=SERVER,
        port=0,
        bind_host="127.0.0.1",
        tls_dir=pki[SERVER],
        allowed_peers=frozenset({"api-gateway", "location-worker"}),
        shutdown_grace_seconds=2.0,
    )


@pytest.fixture
async def server(settings):
    service = GrpcService(settings, [register_probe], service_names=["circleup.test.v1.Probe"])
    await service.start()
    try:
        yield service
    finally:
        await service.stop(0)


@pytest.fixture
async def channel_for(pki, server):
    opened: list[aio.Channel] = []

    def factory(identity: str = "api-gateway", *, server_name: str = SERVER, plaintext: bool = False):
        target = f"127.0.0.1:{server.port}"
        if plaintext:
            channel = aio.insecure_channel(target)
        else:
            tls = TlsMaterial.from_dir(pki[identity])
            credentials = grpc.ssl_channel_credentials(tls.ca, tls.private_key, tls.certificate)
            channel = aio.secure_channel(
                target, credentials, options=[("grpc.ssl_target_name_override", server_name)]
            )
        opened.append(channel)
        return channel

    yield factory
    for channel in opened:
        await channel.close()
