"""Redis access for location-svc and location-worker, from the environment that Compose supplies (CU-053).

``python -m location_svc.redis_client`` checks that Redis answers this workload. The worker's
health check runs it.

What each user may do is in infra/compose/runtime/redis-entrypoint.sh, and how long location data
stays in Redis is in docs/private-data-security.md.
"""
from __future__ import annotations

import asyncio
import os
import ssl
import sys
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path

from redis.asyncio import Redis
from redis.asyncio.retry import Retry
from redis.backoff import ExponentialWithJitterBackoff
from redis.exceptions import RedisError

from circleup_grpc import ConfigurationError

CONNECT_TIMEOUT = 2.0
#: Longest wait for an answer. A blocking read (XREADGROUP BLOCK) must ask for less than this.
COMMAND_TIMEOUT = 5.0
#: Further tries after a lost connection or a timeout. Redis may have applied the first one, so every
#: write must be safe to repeat. Errors that Redis answers, such as "out of memory", are not repeated.
RETRIES = 2


@dataclass(frozen=True)
class RedisSettings:
    host: str
    #: The workload's own ACL user.
    user: str
    password: str = field(repr=False)
    ca_file: Path
    port: int = 6379

    @classmethod
    def from_env(cls, environ: Mapping[str, str] | None = None) -> RedisSettings:
        env = os.environ if environ is None else environ

        def required(key: str) -> str:
            value = env.get(key, "").strip()
            if not value:
                raise ConfigurationError(f"{key} is required")
            return value

        file, ca_file = Path(required("CIRCLEUP_REDIS_PASSWORD_FILE")), Path(required("CIRCLEUP_REDIS_CA_FILE"))
        try:
            password = file.read_text(encoding="ascii").strip()
        except (OSError, UnicodeDecodeError):
            raise ConfigurationError(f"redis password file is not readable: {file}") from None
        if not password:
            raise ConfigurationError(f"redis password file is empty: {file}")
        if not ca_file.is_file():
            raise ConfigurationError(f"redis CA file is not readable: {ca_file}")
        return cls(host=required("CIRCLEUP_REDIS_HOST"), user=required("CIRCLEUP_REDIS_USER"), password=password, ca_file=ca_file)

    def client(self) -> Redis:
        """A client that always uses TLS, checks the server's name and gives up in bounded time. Close it with ``aclose()``."""
        return Redis(
            host=self.host, port=self.port, username=self.user, password=self.password,
            ssl=True, ssl_cert_reqs="required", ssl_check_hostname=True, ssl_ca_certs=str(self.ca_file),
            ssl_min_version=ssl.TLSVersion.TLSv1_2,
            socket_connect_timeout=CONNECT_TIMEOUT, socket_timeout=COMMAND_TIMEOUT, health_check_interval=30,
            retry=Retry(ExponentialWithJitterBackoff(base=0.1, cap=1.0), RETRIES), max_connections=20,
        )


async def _check() -> None:
    client = RedisSettings.from_env().client()
    try:
        await client.ping()
    finally:
        await client.aclose()


def main() -> int:
    try:
        asyncio.run(_check())
    except (ConfigurationError, RedisError, OSError) as error:
        print(f"redis check failed: {error}", file=sys.stderr)
        return 1
    print("redis answers")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
