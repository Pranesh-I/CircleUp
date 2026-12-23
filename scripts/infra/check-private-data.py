"""Checks of verify-private-data.mjs, run inside a Location container with that workload's own secrets (CU-053).

Usage: python - <phase>, with this file on standard input.
"""
from __future__ import annotations

import asyncio
import contextlib
import os
import socket
import ssl
import sys
from dataclasses import replace
from pathlib import Path

import psycopg
from redis.asyncio import Redis
from redis.exceptions import (
    AuthenticationError,
    NoPermissionError,
    OutOfMemoryError,
    RedisError,
    ResponseError,
)
from redis.exceptions import ConnectionError as RedisConnectionError

from circleup_db import DatabaseSettings
from location_svc.redis_client import RedisSettings

STREAM, GROUP = "loc:ingest", "loc-persist"
OTHER_CA = "/run/secrets/other-ca.crt"
WORKLOAD = os.environ["CIRCLEUP_SERVICE_NAME"]


def passed(message: str) -> None:
    print(f"PASS: {message}")


async def refused(error: type[Exception], text: str, call) -> None:
    try:
        await call
    except error as found:
        chain, cause = str(found), found.__cause__ or found.__context__
        while cause:
            chain, cause = f"{chain} | {cause}", cause.__cause__ or cause.__context__
        assert text in chain, f"expected {text!r}, got {type(found).__name__}: {chain}"
    else:
        raise AssertionError(f"not refused; expected {text!r}")


async def ping(settings: RedisSettings) -> None:
    async with contextlib.AsyncExitStack() as stack:
        client = settings.client()
        stack.push_async_callback(client.aclose)
        await client.ping()


async def database(user: str) -> None:
    settings = DatabaseSettings.from_env()
    assert settings.sslmode == "verify-full" and settings.user == user
    right = {"host": settings.host, "dbname": settings.name, "user": settings.user, "password": settings.password,
             "sslmode": "verify-full", "sslrootcert": settings.ca_file, "connect_timeout": 5}

    async def connect(**changes) -> tuple:
        async with await psycopg.AsyncConnection.connect(**{**right, **changes}) as connection:
            row = await (await connection.execute("SELECT ssl, version FROM pg_stat_ssl WHERE pid = pg_backend_pid()")).fetchone()
            assert row
            return row

    assert await connect() == (True, "TLSv1.3")
    address = socket.gethostbyname(settings.host)
    for text, changes in {
        "no encryption": {"sslmode": "disable"},
        "certificate verify failed": {"sslrootcert": OTHER_CA},
        "does not match host name": {"host": "other-name.invalid", "hostaddr": address},
        "password authentication failed": {"password": "wrong"},
        "no pg_hba.conf entry": {"dbname": "identity_db"},
        'user "circleup_admin"': {"user": "circleup_admin", "dbname": "postgres"},
    }.items():
        await refused(psycopg.OperationalError, text, connect(**changes))
    passed(f"{WORKLOAD} to PostgreSQL: TLS 1.3 with a verified name; plaintext, another CA, another host name, a wrong password, "
           "another service's database and the administrator refused")


async def redis_transport() -> None:
    settings = RedisSettings.from_env()
    await ping(settings)
    address = socket.gethostbyname(settings.host)
    await refused(RedisConnectionError, "CERTIFICATE_VERIFY_FAILED", ping(replace(settings, ca_file=Path(OTHER_CA))))
    await refused(RedisConnectionError, "not valid for", ping(replace(settings, host=address)))
    for changes in ({"password": "wrong"}, {"user": "circleup_bootstrap"}, {"user": "default"}, {"user": "circleup_health"}):
        await refused(AuthenticationError, "invalid username-password pair", ping(replace(settings, **changes)))

    def raw(connection: socket.socket) -> bytes:
        connection.settimeout(5)
        connection.sendall(b"PING\r\n")
        with contextlib.suppress(ConnectionResetError):
            return connection.recv(100)
        return b""

    with socket.create_connection((settings.host, settings.port), 5) as plain:
        assert not raw(plain).startswith(b"+"), "Redis answered without TLS"
    tls = ssl.create_default_context(cafile=str(settings.ca_file))
    with socket.create_connection((settings.host, settings.port), 5) as connection:
        with tls.wrap_socket(connection, server_hostname=settings.host) as secure:
            assert raw(secure).startswith(b"-NOAUTH"), "Redis answered without a sign-in"
    passed(f"{WORKLOAD} to Redis: verified TLS; plaintext, another CA, another host name, no sign-in, "
           "a wrong password and other users refused")


async def denied(client: Redis, *commands: str) -> None:
    for command in commands:
        await refused(NoPermissionError, "permission", client.execute_command(*command.split()))
    # Redis refuses this one for everybody, before it looks at the user.
    await refused(ResponseError, "DEBUG command not allowed", client.execute_command("DEBUG", "SLEEP", "0"))


#: Reading everything, administration and code. No workload may run these.
NEVER = ("CONFIG GET maxmemory", "CONFIG SET maxmemory 0", "FLUSHALL", "FLUSHDB", "KEYS *", "SCAN 0", "ACL LIST", "ACL WHOAMI",
         "SHUTDOWN", "SAVE", "BGSAVE", "MONITOR", "CLIENT LIST", "INFO", "MODULE LIST", "REPLICAOF NO ONE",
         "SLOWLOG GET", "DUMP loc:ingest", "RENAME loc:ingest loc:x", "FUNCTION LIST", "SCRIPT FLUSH")


async def service(client: Redis) -> None:
    """location-svc accepts a sample exactly once, and serves the latest positions."""
    async def accept(sequence: int) -> bool:
        key = f"loc:dedup:synthetic:{sequence}"
        async with client.pipeline(transaction=True) as pipe:
            await pipe.watch(key)
            if await pipe.get(key):
                return False
            pipe.multi()
            pipe.set(key, "event", ex=60)
            pipe.xadd(STREAM, {"sample": f"synthetic-{sequence}"})
            await pipe.execute()
            return True

    assert [await accept(1), await accept(1), await accept(2)] == [True, False, True]
    assert await client.xlen(STREAM) == 2
    await client.set("loc:latest:synthetic:one", "position", ex=60)
    assert await client.mget("loc:latest:synthetic:one") == [b"position"]
    await client.delete("loc:latest:synthetic:one")
    listener = client.pubsub()
    await listener.subscribe("loc:fanout:synthetic")
    await client.publish("loc:fanout:synthetic", "changed")
    await listener.aclose()
    await denied(client, f"XRANGE {STREAM} - +", f"XREAD STREAMS {STREAM} 0", f"XREADGROUP GROUP {GROUP} me STREAMS {STREAM} >",
                 f"XACK {STREAM} {GROUP} 1-1", f"XTRIM {STREAM} MAXLEN 0", f"XDEL {STREAM} 1-1", f"GET {STREAM}",
                 "SET other 1", "GET other", "XADD loc:other * a b", "PUBLISH other x", "SUBSCRIBE other", "PSUBSCRIBE *",
                 "EVAL return(1) 0", "BGREWRITEAOF", *NEVER)
    passed("location-svc: accepts a repeated sample once and serves latest positions; cannot read, confirm or trim the queue")


async def worker(client: Redis) -> None:
    """location-worker reads both samples, confirms them, and trims only what is confirmed."""
    await client.xgroup_create(STREAM, GROUP, id="0")
    [[_, entries]] = await client.xreadgroup(GROUP, "first", {STREAM: ">"}, count=10, block=1000)
    assert [fields[b"sample"] for _, fields in entries] == [b"synthetic-1", b"synthetic-2"]
    claimed = (await client.xautoclaim(STREAM, GROUP, "second", min_idle_time=0))[1]
    assert [i for i, _ in claimed] == [i for i, _ in entries]
    first, second = (i for i, _ in entries)
    async with client.pipeline(transaction=True) as pipe:
        pipe.set("loc:latest:synthetic:one", "position", ex=60)
        pipe.publish("loc:fanout:synthetic", "changed")
        await pipe.execute()
    await client.xack(STREAM, GROUP, first)
    oldest_open = (await client.xpending(STREAM, GROUP))["min"]
    assert oldest_open == second
    assert await client.xtrim(STREAM, minid=oldest_open, approximate=False) == 1
    assert await client.xlen(STREAM) == 1
    await denied(client, f"XADD {STREAM} * a b", f"XGROUP DELCONSUMER {STREAM} {GROUP} second",
                 f"XGROUP DESTROY {STREAM} {GROUP}", f"XGROUP SETID {STREAM} {GROUP} $", f"DEL {STREAM} other",
                 "GET loc:dedup:synthetic:1", "SET other 1", "PUBLISH other x", "SUBSCRIBE loc:fanout:synthetic",
                 "EVAL return(1) 0", *NEVER)
    passed("location-worker: reads, claims, confirms and trims the queue; cannot add samples or drop open ones with a consumer")


async def rewrite(client: Redis) -> None:
    await client.bgrewriteaof()


async def full(client: Redis) -> None:
    """With no memory left Redis says so, and keeps what it accepted."""
    kept = await client.xlen(STREAM)
    await refused(OutOfMemoryError, "maxmemory", client.xadd(STREAM, {"sample": "synthetic-3"}))
    assert await client.xlen(STREAM) == kept
    passed("full memory: a new sample is refused with an error and no accepted sample is deleted")


async def drain(client: Redis) -> None:
    """The worker can still empty the queue while memory is full."""
    left = await client.xreadgroup(GROUP, "second", {STREAM: "0"})
    entries = left[0][1]
    assert [fields[b"sample"] for _, fields in entries] == [b"synthetic-2"]
    for entry, _ in entries:
        await client.xack(STREAM, GROUP, entry)
        await client.xdel(STREAM, entry)
    assert await client.xlen(STREAM) == 0
    passed("the open sample survived a killed Redis and the worker empties the queue while memory is full")


async def main() -> None:
    phase = sys.argv[1]
    if phase == "access":
        await database("location_svc_app")
        await redis_transport()
        return
    client = RedisSettings.from_env().client()
    try:
        await {"service": service, "worker": worker, "rewrite": rewrite, "full": full, "drain": drain}[phase](client)
    finally:
        await client.aclose()


try:
    asyncio.run(main())
except (AssertionError, RedisError, psycopg.Error, OSError) as problem:
    print(f"FAIL: {WORKLOAD} {sys.argv[1]}: {type(problem).__name__}: {problem}", file=sys.stderr)
    raise SystemExit(1) from None
