"""Broker settings from the environment that Compose supplies."""
from __future__ import annotations

import os
import ssl
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path

import aio_pika
from aio_pika.abc import AbstractConnection

from circleup_grpc import ConfigurationError

from .contract import VHOST


@dataclass(frozen=True)
class BrokerSettings:
    #: Workload name, which is also the broker user.
    service: str
    host: str
    password: str = field(repr=False)
    tls_dir: Path = Path("/run/secrets")
    port: int = 5671

    @classmethod
    def from_env(cls, environ: Mapping[str, str] | None = None) -> BrokerSettings:
        env = os.environ if environ is None else environ

        def required(key: str) -> str:
            value = env.get(key, "").strip()
            if not value:
                raise ConfigurationError(f"{key} is required")
            return value

        file = Path(required("CIRCLEUP_BROKER_PASSWORD_FILE"))
        try:
            password = file.read_text(encoding="ascii").strip()
        except (OSError, UnicodeDecodeError):
            raise ConfigurationError(f"broker password file is not readable: {file}") from None
        if not password:
            raise ConfigurationError(f"broker password file is empty: {file}")
        return cls(service=required("CIRCLEUP_SERVICE_NAME"), host=required("CIRCLEUP_BROKER_HOST"), password=password,
                   tls_dir=Path(env.get("CIRCLEUP_TLS_DIR") or "/run/secrets"))

    def tls(self) -> ssl.SSLContext:
        """Mutual TLS with the workload certificate; the broker's name is verified."""
        context = ssl.create_default_context(cafile=str(self.tls_dir / "ca.crt"))
        context.load_cert_chain(self.tls_dir / "tls.crt", self.tls_dir / "tls.key")
        return context

    async def connect(self) -> AbstractConnection:
        return await aio_pika.connect(host=self.host, port=self.port, login=self.service, password=self.password,
                                      virtualhost=VHOST, ssl=True, ssl_context=self.tls(), timeout=10)
