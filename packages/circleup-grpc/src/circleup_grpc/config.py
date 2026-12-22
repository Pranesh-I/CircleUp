"""Environment-driven, validated settings for a CircleUp gRPC service."""
from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path

from .errors import ConfigurationError
from .registry import CALLER_WORKLOADS, RESERVED_PORTS, SERVICE_PORTS

DEFAULT_TLS_DIR = Path("/run/secrets")
DEFAULT_ALLOWED_PEERS = frozenset({"api-gateway"})
_LOG_LEVELS = frozenset({"DEBUG", "INFO", "WARNING", "ERROR"})


@dataclass(frozen=True)
class ServiceSettings:
    """Validated runtime settings.

    ``port`` 0 binds an ephemeral port and exists for tests only;
    :meth:`from_env` always uses the registry port of the named service.
    """

    service_name: str
    port: int
    bind_host: str = "0.0.0.0"  # noqa: S104 - private container network
    tls_dir: Path = DEFAULT_TLS_DIR
    allowed_peers: frozenset[str] = DEFAULT_ALLOWED_PEERS
    shutdown_grace_seconds: float = 10.0
    max_concurrent_rpcs: int = 256
    max_message_bytes: int = 4 * 1024 * 1024
    log_level: str = "INFO"
    log_json: bool = True

    def __post_init__(self) -> None:
        if self.service_name not in SERVICE_PORTS:
            raise ConfigurationError(
                f"unknown service {self.service_name!r}; expected one of {sorted(SERVICE_PORTS)}"
            )
        if self.port in RESERVED_PORTS:
            raise ConfigurationError(f"port {self.port} is reserved and must not be bound")
        if self.port != 0 and self.port != SERVICE_PORTS[self.service_name]:
            raise ConfigurationError(
                f"{self.service_name} must use registry port {SERVICE_PORTS[self.service_name]}"
            )
        if not self.allowed_peers:
            raise ConfigurationError("allowed peer list must not be empty")
        unknown = self.allowed_peers - CALLER_WORKLOADS
        if unknown:
            raise ConfigurationError(f"unknown peer workloads: {sorted(unknown)}")
        if self.service_name in self.allowed_peers:
            raise ConfigurationError("a service must not allow itself as a domain RPC caller")
        if not 0 < self.shutdown_grace_seconds <= 60:
            raise ConfigurationError("shutdown grace must be within (0, 60] seconds")
        if not 1 <= self.max_concurrent_rpcs <= 10_000:
            raise ConfigurationError("max concurrent RPCs must be within [1, 10000]")
        if not 1024 <= self.max_message_bytes <= 16 * 1024 * 1024:
            raise ConfigurationError("max message size must be within [1 KiB, 16 MiB]")
        if self.log_level not in _LOG_LEVELS:
            raise ConfigurationError(f"log level must be one of {sorted(_LOG_LEVELS)}")

    @property
    def ca_file(self) -> Path:
        return self.tls_dir / "ca.crt"

    @property
    def cert_file(self) -> Path:
        return self.tls_dir / "tls.crt"

    @property
    def key_file(self) -> Path:
        return self.tls_dir / "tls.key"

    @classmethod
    def from_env(cls, environ: Mapping[str, str] | None = None) -> ServiceSettings:
        env = os.environ if environ is None else environ
        name = _required(env, "CIRCLEUP_SERVICE_NAME")
        if name not in SERVICE_PORTS:
            raise ConfigurationError(f"unknown CIRCLEUP_SERVICE_NAME {name!r}")
        port = _integer(env, "CIRCLEUP_GRPC_PORT", SERVICE_PORTS[name])
        if port == 0:
            raise ConfigurationError("CIRCLEUP_GRPC_PORT must be the registry port, not 0")
        peers_text = env.get("CIRCLEUP_ALLOWED_PEERS", ",".join(sorted(DEFAULT_ALLOWED_PEERS)))
        peers = frozenset(p.strip() for p in peers_text.split(",") if p.strip())
        return cls(
            service_name=name,
            port=port,
            bind_host=env.get("CIRCLEUP_GRPC_BIND_HOST", "0.0.0.0"),  # noqa: S104 - private container network
            tls_dir=Path(env.get("CIRCLEUP_TLS_DIR", str(DEFAULT_TLS_DIR))),
            allowed_peers=peers,
            shutdown_grace_seconds=_number(env, "CIRCLEUP_GRPC_SHUTDOWN_GRACE_SECONDS", 10.0),
            max_concurrent_rpcs=_integer(env, "CIRCLEUP_GRPC_MAX_CONCURRENT_RPCS", 256),
            max_message_bytes=_integer(env, "CIRCLEUP_GRPC_MAX_MESSAGE_BYTES", 4 * 1024 * 1024),
            log_level=env.get("CIRCLEUP_LOG_LEVEL", "INFO").upper(),
            log_json=env.get("CIRCLEUP_LOG_FORMAT", "json").lower() != "text",
        )


def _required(env: Mapping[str, str], key: str) -> str:
    value = env.get(key, "").strip()
    if not value:
        raise ConfigurationError(f"{key} is required")
    return value


def _integer(env: Mapping[str, str], key: str, default: int) -> int:
    raw = env.get(key)
    if raw is None or raw.strip() == "":
        return default
    try:
        return int(raw)
    except ValueError:
        raise ConfigurationError(f"{key} must be an integer") from None


def _number(env: Mapping[str, str], key: str, default: float) -> float:
    raw = env.get(key)
    if raw is None or raw.strip() == "":
        return default
    try:
        return float(raw)
    except ValueError:
        raise ConfigurationError(f"{key} must be a number") from None
