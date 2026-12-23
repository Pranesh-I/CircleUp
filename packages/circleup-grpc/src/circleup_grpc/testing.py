"""Pytest plugin: a disposable PKI and in-process mTLS servers.

Enable it with ``pytest_plugins = ["circleup_grpc.testing"]``. The PKI mirrors
CU-011, lives in a temporary directory, and never touches infra/compose/secrets.
``signed_actor`` stands in for Identity: it signs principals with the test PKI.
"""
from __future__ import annotations

import datetime as dt
import ipaddress
from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager
from pathlib import Path

import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID

from .config import ServiceSettings
from .context import Actor
from .principal import PrincipalSigner
from .registry import CALLER_WORKLOADS, SERVICE_PEERS, spiffe_id
from .server import GrpcService, Registrar
from .tls import TlsMaterial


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
    for workload in sorted(CALLER_WORKLOADS):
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


@asynccontextmanager
async def serve(service: str, registrars: Sequence[Registrar], pki: dict[str, Path]) -> AsyncIterator[int]:
    """Run ``service`` on a random loopback port with its real caller allowlist."""
    settings = ServiceSettings(service_name=service, port=0, bind_host="127.0.0.1", tls_dir=pki[service],
                               allowed_peers=SERVICE_PEERS[service], shutdown_grace_seconds=1.0)
    server = GrpcService(settings, registrars)
    port = await server.start()
    try:
        yield port
    finally:
        await server.stop(0)


def signed_actor(pki: dict[str, Path], account_id: str, subject: str = "", contacts: Sequence[str] = ()) -> Actor:
    """An actor as Identity would sign it. ``actor_var.set(signed_actor(pki, "a1"))`` makes calls act for a1."""
    subject = subject or f"subject-{account_id}"
    token = PrincipalSigner(client_tls("identity-svc", pki)).sign(account_id, subject, contacts)
    return Actor(account_id, subject, token=token, verified_contacts=tuple(contacts))


def client_tls(workload: str, pki: dict[str, Path]) -> TlsMaterial:
    return TlsMaterial.from_dir(pki[workload])
