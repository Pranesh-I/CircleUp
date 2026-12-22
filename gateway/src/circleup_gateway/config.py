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

    def __post_init__(self) -> None:
        unknown = self.required_services - set(SERVICE_PORTS)
        if unknown:
            raise ConfigurationError(f"unknown required services: {sorted(unknown)}")
        if not 1024 <= self.max_body_bytes <= 4 * 1024 * 1024:
            raise ConfigurationError("max body size must be within [1 KiB, 4 MiB]")

    @classmethod
    def from_env(cls, environ: Mapping[str, str] | None = None) -> GatewaySettings:
        env = os.environ if environ is None else environ
        names = env.get("CIRCLEUP_GATEWAY_REQUIRED_SERVICES")
        try:
            body = int(env.get("CIRCLEUP_GATEWAY_MAX_BODY_BYTES") or cls.max_body_bytes)
        except ValueError:
            raise ConfigurationError("CIRCLEUP_GATEWAY_MAX_BODY_BYTES must be an integer") from None
        return cls(
            tls_dir=Path(env.get("CIRCLEUP_TLS_DIR") or "/run/secrets"),
            required_services=DEFAULT_REQUIRED if names is None else frozenset(
                n.strip() for n in names.split(",") if n.strip()),
            max_body_bytes=body,
            log_level=(env.get("CIRCLEUP_LOG_LEVEL") or "INFO").upper(),
        )
