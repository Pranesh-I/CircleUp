"""Fixtures: a disposable test PKI mirroring CU-011 and a running test server.

The PKI is generated per test session in a temporary directory with the
``cryptography`` test dependency; it never touches infra/compose/secrets.
"""
from __future__ import annotations

import datetime as dt
import ipaddress
from pathlib import Path

import grpc
import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID
from grpc import aio

from circleup_grpc import GrpcService, ServiceSettings, TlsMaterial
from circleup_grpc.registry import spiffe_id

from .probe_service import register_probe

SERVER = "group-svc"


def _key():
    return ec.generate_private_key(ec.SECP256R1())


def _pem_key(key) -> bytes:
    return key.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption(),
    )


def _ca(name: str):
    key = _key()
    subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, name)])
    now = dt.datetime.now(dt.timezone.utc)
    cert = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(subject)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - dt.timedelta(minutes=5))
        .not_valid_after(now + dt.timedelta(days=1))
        .add_extension(x509.BasicConstraints(ca=True, path_length=0), critical=True)
        .add_extension(
            x509.KeyUsage(False, False, False, False, False, True, True, False, False), critical=True
        )
        .add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()), critical=False)
        .sign(key, hashes.SHA256())
    )
    return key, cert


def _leaf(ca_key, ca_cert, workload: str, *, uris: list[str] | None = None):
    key = _key()
    now = dt.datetime.now(dt.timezone.utc)
    names: list[x509.GeneralName] = [
        x509.DNSName(workload),
        x509.DNSName("localhost"),
        x509.IPAddress(ipaddress.ip_address("127.0.0.1")),
    ]
    names += [x509.UniformResourceIdentifier(u) for u in (uris if uris is not None else [spiffe_id(workload)])]
    cert = (
        x509.CertificateBuilder()
        .subject_name(x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, workload)]))
        .issuer_name(ca_cert.subject)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - dt.timedelta(minutes=5))
        .not_valid_after(now + dt.timedelta(days=1))
        .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
        .add_extension(x509.SubjectAlternativeName(names), critical=False)
        .add_extension(
            x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH, ExtendedKeyUsageOID.CLIENT_AUTH]),
            critical=False,
        )
        .add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()), critical=False)
        .add_extension(
            x509.AuthorityKeyIdentifier.from_issuer_public_key(ca_key.public_key()), critical=False
        )
        .sign(ca_key, hashes.SHA256())
    )
    return key, cert


def _write(directory: Path, ca_cert, key, cert) -> Path:
    directory.mkdir(parents=True)
    (directory / "ca.crt").write_bytes(ca_cert.public_bytes(serialization.Encoding.PEM))
    (directory / "tls.crt").write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    (directory / "tls.key").write_bytes(_pem_key(key))
    return directory


@pytest.fixture(scope="session")
def pki(tmp_path_factory) -> dict[str, Path]:
    root = tmp_path_factory.mktemp("pki")
    ca_key, ca_cert = _ca("CircleUp Test CA")
    rogue_key, rogue_cert = _ca("Untrusted Test CA")
    dirs = {}
    for workload in ("group-svc", "api-gateway", "expense-svc", "location-worker"):
        dirs[workload] = _write(root / workload, ca_cert, *_leaf(ca_key, ca_cert, workload))
    dirs["no-uri"] = _write(root / "no-uri", ca_cert, *_leaf(ca_key, ca_cert, "api-gateway", uris=[]))
    dirs["foreign-domain"] = _write(
        root / "foreign-domain",
        ca_cert,
        *_leaf(ca_key, ca_cert, "api-gateway", uris=[spiffe_id("api-gateway"), "spiffe://evil.example/api-gateway"]),
    )
    # Client signed by a CA the server does not trust (but it trusts the real server).
    dirs["untrusted-client"] = _write(root / "untrusted-client", ca_cert, *_leaf(rogue_key, rogue_cert, "api-gateway"))
    # Client that trusts only the rogue CA, so it must reject the real server.
    dirs["untrusted-server"] = _write(root / "untrusted-server", rogue_cert, *_leaf(rogue_key, rogue_cert, "api-gateway"))
    return dirs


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
