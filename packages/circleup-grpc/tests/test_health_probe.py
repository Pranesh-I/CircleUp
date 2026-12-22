from __future__ import annotations

import asyncio

from circleup_grpc import health_probe
from circleup_grpc.config import ServiceSettings


def _probe_settings(pki, port: int) -> ServiceSettings:
    # The registry port cannot be used in tests; build settings with port 0
    # validation and then point the probe at the ephemeral port.
    settings = ServiceSettings("group-svc", 0, tls_dir=pki["group-svc"])
    object.__setattr__(settings, "port", port)
    return settings


async def test_probe_reports_serving_with_own_identity(pki, server):
    status = await health_probe.check(
        _probe_settings(pki, server.port), host="127.0.0.1", service="", timeout=3
    )
    assert status == "SERVING"


def test_probe_cli_misconfigured_exit_code(monkeypatch, capsys):
    monkeypatch.delenv("CIRCLEUP_SERVICE_NAME", raising=False)
    assert health_probe.main([]) == 2
    assert "CIRCLEUP_SERVICE_NAME is required" in capsys.readouterr().err


def test_probe_cli_unreachable_exit_code(monkeypatch, pki, unused_tcp_port):
    monkeypatch.setattr(
        ServiceSettings, "from_env", classmethod(lambda cls: _probe_settings(pki, unused_tcp_port))
    )
    assert health_probe.main(["--timeout", "1"]) == 1


def test_probe_cli_serving_exit_code(monkeypatch, pki, settings):
    from circleup_grpc import GrpcService

    async def scenario():
        service = GrpcService(settings)
        await service.start()
        monkeypatch.setattr(
            ServiceSettings, "from_env", classmethod(lambda cls: _probe_settings(pki, service.port))
        )
        try:
            return await asyncio.to_thread(health_probe.main, [])
        finally:
            await service.stop(0)

    assert asyncio.run(scenario()) == 0
