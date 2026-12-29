"""Redis settings and their limits (CU-053). TLS, users and permissions are checked against a real Redis
by scripts/infra/verify-private-data.mjs."""
from __future__ import annotations

import asyncio
import ssl
import time

import pytest
from redis.exceptions import ConnectionError as RedisConnectionError
from redis.exceptions import TimeoutError as RedisTimeoutError

from circleup_grpc import ConfigurationError
from location_svc import redis_client
from location_svc.redis_client import RedisSettings


@pytest.fixture
def env(tmp_path):
    (tmp_path / "password").write_text("synthetic-password\n")
    (tmp_path / "ca.crt").write_text("synthetic")
    return {"CIRCLEUP_REDIS_HOST": "redis", "CIRCLEUP_REDIS_USER": "location-svc",
            "CIRCLEUP_REDIS_PASSWORD_FILE": str(tmp_path / "password"), "CIRCLEUP_REDIS_CA_FILE": str(tmp_path / "ca.crt")}


def test_the_client_always_verifies_the_server(env):
    settings = RedisSettings.from_env(env)
    options = settings.client().connection_pool.connection_kwargs
    assert (options["username"], options["password"]) == ("location-svc", "synthetic-password")
    assert (options["ssl_cert_reqs"], options["ssl_check_hostname"], options["ssl_ca_certs"]) == (
        "required", True, env["CIRCLEUP_REDIS_CA_FILE"])
    assert "synthetic-password" not in repr(settings)


@pytest.mark.parametrize("key", ["HOST", "USER", "PASSWORD_FILE", "CA_FILE"])
def test_every_setting_is_required(env, key):
    with pytest.raises(ConfigurationError, match=f"CIRCLEUP_REDIS_{key} is required"):
        RedisSettings.from_env({**env, f"CIRCLEUP_REDIS_{key}": ""})


@pytest.mark.parametrize("key", ["PASSWORD_FILE", "CA_FILE"])
def test_a_missing_file_stops_the_start(env, key):
    with pytest.raises(ConfigurationError, match="not readable"):
        RedisSettings.from_env({**env, f"CIRCLEUP_REDIS_{key}": "/nowhere"})


@pytest.mark.parametrize("wait", [0, 1], ids=["hangs up", "never answers"])
async def test_retries_are_limited(pki, monkeypatch, wait):
    monkeypatch.setattr(redis_client, "COMMAND_TIMEOUT", 0.3)
    tls = ssl.create_default_context(ssl.Purpose.CLIENT_AUTH)
    tls.load_cert_chain(pki["location-svc"] / "tls.crt", pki["location-svc"] / "tls.key")
    connections = 0

    async def silent(reader, writer):
        nonlocal connections
        connections += 1
        await asyncio.sleep(wait)
        writer.close()

    server = await asyncio.start_server(silent, "127.0.0.1", 0, ssl=tls)
    port = server.sockets[0].getsockname()[1]
    client = RedisSettings("127.0.0.1", "location-svc", "synthetic", pki["location-svc"] / "ca.crt", port).client()
    started = time.monotonic()
    with pytest.raises((RedisConnectionError, RedisTimeoutError)):
        await client.ping()
    assert connections == 1 + redis_client.RETRIES
    assert time.monotonic() - started < 5
    await client.aclose()
    server.close()
