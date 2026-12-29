"""Call's own settings from the environment."""
from __future__ import annotations

import datetime as dt
import os
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import urlsplit

from circleup_grpc import ConfigurationError

#: Not decided by the business rules (docs/contract-coverage.md, "Values to set before their wave").
DEFAULT_RING_SECONDS = 45
#: The member's own computer. Only there may an app connect without TLS, as the web app allows too.
LOOPBACK = frozenset({"localhost", "127.0.0.1", "::1"})


@dataclass(frozen=True)
class LiveKitSettings:
    #: Where Call reaches LiveKit's API.
    url: str
    #: Where the members' apps connect.
    public_url: str
    api_key: str
    api_secret: str = field(repr=False)
    ca_file: Path | None = None

    @classmethod
    def from_env(cls, environ: Mapping[str, str] | None = None) -> LiveKitSettings | None:
        """None if LiveKit is not configured at all. Half a configuration is an error."""
        env = os.environ if environ is None else environ
        names = ("CIRCLEUP_LIVEKIT_URL", "CIRCLEUP_LIVEKIT_PUBLIC_URL", "CIRCLEUP_LIVEKIT_API_KEY",
                 "CIRCLEUP_LIVEKIT_API_SECRET_FILE")
        values = [env.get(name, "").strip() for name in names]
        if not any(values):
            return None
        for name, value in zip(names, values, strict=True):
            if not value:
                raise ConfigurationError(f"{name} is required")
        url, public_url, key, file = values
        for name, value, scheme in ((names[0], url, "https"), (names[1], public_url, "wss")):
            parts = urlsplit(value)
            is_local = name == names[1] and parts.scheme == "ws" and parts.hostname in LOOPBACK
            if not (parts.scheme == scheme or is_local) or not parts.hostname or parts.username or parts.query:
                raise ConfigurationError(f"{name} must be a {scheme}:// address")
        try:
            secret = Path(file).read_text(encoding="ascii").strip()
        except (OSError, UnicodeDecodeError):
            raise ConfigurationError(f"LiveKit secret file is not readable: {file}") from None
        if len(secret) < 32:
            raise ConfigurationError("the LiveKit secret must have at least 32 characters")
        ca = env.get("CIRCLEUP_LIVEKIT_CA_FILE", "").strip()
        return cls(url, public_url, key, secret, Path(ca) if ca else None)


def ring_time(environ: Mapping[str, str] | None = None) -> dt.timedelta:
    env = os.environ if environ is None else environ
    try:
        seconds = int(env.get("CIRCLEUP_CALL_RING_SECONDS") or DEFAULT_RING_SECONDS)
    except ValueError:
        seconds = 0
    if not 10 <= seconds <= 120:
        raise ConfigurationError("CIRCLEUP_CALL_RING_SECONDS must be within 10 and 120")
    return dt.timedelta(seconds=seconds)
