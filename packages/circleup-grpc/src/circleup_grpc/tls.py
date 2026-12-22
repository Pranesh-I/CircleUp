"""mTLS credential loading for the CU-011 workload secret layout.

Each workload mounts ``ca.crt``, ``tls.crt`` and ``tls.key`` read-only (by
default under ``/run/secrets``). Servers always require and verify a client
certificate; there is deliberately no plaintext or server-only TLS option.
"""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import grpc

from .errors import ConfigurationError


@dataclass(frozen=True)
class TlsMaterial:
    ca: bytes
    certificate: bytes
    private_key: bytes

    @classmethod
    def load(cls, ca_file: Path, cert_file: Path, key_file: Path) -> TlsMaterial:
        return cls(
            ca=_read_pem(ca_file, "CERTIFICATE"),
            certificate=_read_pem(cert_file, "CERTIFICATE"),
            private_key=_read_pem(key_file, "PRIVATE KEY"),
        )

    @classmethod
    def from_dir(cls, tls_dir: Path) -> TlsMaterial:
        return cls.load(tls_dir / "ca.crt", tls_dir / "tls.crt", tls_dir / "tls.key")


def server_credentials(material: TlsMaterial) -> grpc.ServerCredentials:
    return grpc.ssl_server_credentials(
        [(material.private_key, material.certificate)],
        root_certificates=material.ca,
        require_client_auth=True,
    )


def channel_credentials(material: TlsMaterial) -> grpc.ChannelCredentials:
    return grpc.ssl_channel_credentials(
        root_certificates=material.ca,
        private_key=material.private_key,
        certificate_chain=material.certificate,
    )


def _read_pem(path: Path, label: str) -> bytes:
    # Messages name the file only; key material is never echoed.
    try:
        data = path.read_bytes()
    except FileNotFoundError:
        raise ConfigurationError(f"TLS file not found: {path}") from None
    except PermissionError:
        raise ConfigurationError(f"TLS file not readable by this process: {path}") from None
    if b"-----BEGIN " not in data or label.encode() not in data:
        raise ConfigurationError(f"TLS file is not a PEM {label.lower()}: {path}")
    return data
