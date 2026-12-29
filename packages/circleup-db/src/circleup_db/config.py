"""Database settings from the CIRCLEUP_DB_* environment that Compose supplies."""
from __future__ import annotations

import os
import re
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path

from sqlalchemy import URL

_IDENTIFIER = re.compile(r"^[a-z][a-z0-9_]{0,62}$")
_SSL_MODES = frozenset({"disable", "prefer", "require", "verify-ca", "verify-full"})


class DatabaseConfigurationError(Exception):
    """Invalid database settings; messages never contain the password."""


@dataclass(frozen=True)
class DatabaseSettings:
    host: str
    name: str
    user: str
    schema: str
    password: str = field(repr=False)
    port: int = 5432
    sslmode: str = "prefer"
    #: CA certificate that must have signed the server's certificate. Required by the verify modes.
    ca_file: str = ""
    app_role: str = ""

    def __post_init__(self) -> None:
        if not self.app_role:
            object.__setattr__(self, "app_role", f"{self.schema}_app")
        for label in ("name", "user", "schema", "app_role"):
            if not _IDENTIFIER.fullmatch(getattr(self, label)):
                raise DatabaseConfigurationError(f"database {label} is not a valid identifier")
        if self.sslmode not in _SSL_MODES:
            raise DatabaseConfigurationError(f"CIRCLEUP_DB_SSLMODE must be one of {sorted(_SSL_MODES)}")
        if self.sslmode.startswith("verify-") and not self.ca_file:
            raise DatabaseConfigurationError(f"CIRCLEUP_DB_CA_FILE is required with CIRCLEUP_DB_SSLMODE={self.sslmode}")
        if self.ca_file and not Path(self.ca_file).is_file():
            raise DatabaseConfigurationError(f"database CA file is not readable: {self.ca_file}")

    @property
    def url(self) -> URL:
        # psycopg 3 serves both the async service engine and synchronous Alembic.
        query = {"sslmode": self.sslmode, "connect_timeout": "5"}
        if self.ca_file:
            query["sslrootcert"] = self.ca_file
        return URL.create("postgresql+psycopg", self.user, self.password, self.host, self.port, self.name, query)

    @classmethod
    def from_env(cls, environ: Mapping[str, str] | None = None) -> DatabaseSettings:
        env = os.environ if environ is None else environ

        def required(key: str) -> str:
            value = env.get(key, "").strip()
            if not value:
                raise DatabaseConfigurationError(f"{key} is required")
            return value

        password_file = Path(required("CIRCLEUP_DB_PASSWORD_FILE"))
        try:
            password = password_file.read_text(encoding="ascii").strip()
        except (OSError, UnicodeDecodeError):
            raise DatabaseConfigurationError(f"database password file is not readable: {password_file}") from None
        if not password:
            raise DatabaseConfigurationError(f"database password file is empty: {password_file}")
        try:
            port = int(env.get("CIRCLEUP_DB_PORT") or 5432)
        except ValueError:
            raise DatabaseConfigurationError("CIRCLEUP_DB_PORT must be an integer") from None
        return cls(host=required("CIRCLEUP_DB_HOST"), port=port, name=required("CIRCLEUP_DB_NAME"),
                   user=required("CIRCLEUP_DB_USER"), schema=required("CIRCLEUP_DB_SCHEMA"), password=password,
                   sslmode=env.get("CIRCLEUP_DB_SSLMODE") or "prefer", ca_file=env.get("CIRCLEUP_DB_CA_FILE", "").strip())
