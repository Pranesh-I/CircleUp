"""Compatibility with the real CU-011 workload certificates, when generated.

Skipped unless ``node scripts/infra/pki.mjs generate`` (or bootstrap-secrets)
has produced infra/compose/secrets/pki/runtime in this checkout.
"""
from __future__ import annotations

import shutil
from pathlib import Path

import grpc
import pytest

from circleup_grpc import GrpcService, ServiceSettings, TlsMaterial, error_reason

from .probe_service import method, register_probe

RUNTIME = Path(__file__).resolve().parents[3] / "infra/compose/secrets/pki/runtime"


def _workload_dir(tmp_path: Path, workload: str) -> Path:
    target = tmp_path / workload
    target.mkdir()
    shutil.copyfile(RUNTIME / "ca.crt", target / "ca.crt")
    for name in ("tls.crt", "tls.key"):
        shutil.copyfile(RUNTIME / workload / name, target / name)
    return target


def _readable() -> bool:
    try:
        return (RUNTIME / "api-gateway" / "tls.key").read_bytes() != b""
    except OSError:
        return False


pytestmark = pytest.mark.skipif(not _readable(), reason="CU-011 PKI not generated or not readable")


async def test_real_workload_certificates_authorize_by_uri(tmp_path):
    settings = ServiceSettings(
        "group-svc", 0, bind_host="127.0.0.1", tls_dir=_workload_dir(tmp_path, "group-svc"),
        shutdown_grace_seconds=1,
    )
    service = GrpcService(settings, [register_probe])
    await service.start()
    try:
        for workload, expected in (("api-gateway", None), ("expense-svc", "PEER_NOT_AUTHORIZED")):
            tls = TlsMaterial.from_dir(_workload_dir(tmp_path, workload))
            credentials = grpc.ssl_channel_credentials(tls.ca, tls.private_key, tls.certificate)
            async with grpc.aio.secure_channel(
                f"127.0.0.1:{service.port}", credentials,
                options=[("grpc.ssl_target_name_override", "group-svc")],
            ) as channel:
                rpc = channel.unary_unary(method("Echo"))
                if expected is None:
                    assert await rpc(b"ok", timeout=5) == b"ok"
                else:
                    with pytest.raises(grpc.aio.AioRpcError) as info:
                        await rpc(b"ok", timeout=5)
                    assert error_reason(info.value) == expected
    finally:
        await service.stop(0)
