"""Gateway settings from the environment."""
from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path

from circleup_grpc import SERVICE_PORTS, ConfigurationError

#: Every request needs Identity, and every group action needs Group.
DEFAULT_REQUIRED = frozenset({"identity-svc", "group-svc"})


@dataclass(frozen=True)
class GatewaySettings:
    tls_dir: Path = Path("/run/secrets")
    host: str = "0.0.0.0"  # noqa: S104 - private container network, no published port
    port: int = 8080
    required_services: frozenset[str] = DEFAULT_REQUIRED
    max_body_bytes: int = 1024 * 1024
    log_level: str = "INFO"
    #: What one account may ask for in the long run. Half of it may come at once, for example the pictures of an album.
    requests_per_minute: int = 600

    def __post_init__(self) -> None:
        unknown = self.required_services - set(SERVICE_PORTS)
        if unknown:
            raise ConfigurationError(f"unknown required services: {sorted(unknown)}")
        if not 1024 <= self.max_body_bytes <= 4 * 1024 * 1024:
            raise ConfigurationError("max body size must be within [1 KiB, 4 MiB]")
        if not 60 <= self.requests_per_minute <= 100_000:
            raise ConfigurationError("requests per minute must be within [60, 100000]")

    @classmethod
    def from_env(cls, environ: Mapping[str, str] | None = None) -> GatewaySettings:
        env = os.environ if environ is None else environ
        names = env.get("CIRCLEUP_GATEWAY_REQUIRED_SERVICES")
        try:
            body = int(env.get("CIRCLEUP_GATEWAY_MAX_BODY_BYTES") or cls.max_body_bytes)
        except ValueError:
            raise ConfigurationError("CIRCLEUP_GATEWAY_MAX_BODY_BYTES must be an integer") from None
        try:
            requests = int(env.get("CIRCLEUP_GATEWAY_REQUESTS_PER_MINUTE") or cls.requests_per_minute)
        except ValueError:
            raise ConfigurationError("CIRCLEUP_GATEWAY_REQUESTS_PER_MINUTE must be an integer") from None
        return cls(
            tls_dir=Path(env.get("CIRCLEUP_TLS_DIR") or "/run/secrets"),
            required_services=DEFAULT_REQUIRED if names is None else frozenset(
                n.strip() for n in names.split(",") if n.strip()),
            max_body_bytes=body,
            requests_per_minute=requests,
            log_level=(env.get("CIRCLEUP_LOG_LEVEL") or "INFO").upper(),
        )
