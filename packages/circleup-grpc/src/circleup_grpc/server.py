"""Shared asyncio gRPC server skeleton for the eight CircleUp domain services."""
from __future__ import annotations

import asyncio
import contextlib
import logging
import signal
import sys
from collections.abc import Callable, Iterable, Sequence
from contextlib import AbstractAsyncContextManager

from grpc import aio
from grpc_health.v1 import health_pb2, health_pb2_grpc
from grpc_health.v1.health import aio as health_aio

from .config import ServiceSettings
from .errors import ConfigurationError
from .interceptors import ServerPolicyInterceptor
from .observability import configure_logging
from .principal import PrincipalVerifier
from .tls import TlsMaterial, server_credentials
from .tracing import configure_tracing

#: Callback that adds a domain servicer, e.g. ``add_GroupServiceServicer_to_server``.
Registrar = Callable[[aio.Server], None]

#: Resources that live as long as the server, such as a database engine or an
#: outbox task. Entered before the port is bound, exited after in-flight RPCs end.
Lifespan = Callable[[], AbstractAsyncContextManager[None]]

log = logging.getLogger("circleup_grpc.server")

OVERALL = ""  # grpc.health.v1 convention for whole-server health


class GrpcService:
    """Owns one service's gRPC server, health state and graceful shutdown.

    Usage::

        service = GrpcService(settings, [lambda s: add_FooServicer_to_server(Foo(), s)],
                              service_names=["circleup.foo.v1.FooService"])
        await service.serve()  # until SIGTERM/SIGINT
    """

    def __init__(
        self,
        settings: ServiceSettings,
        registrars: Sequence[Registrar] = (),
        *,
        service_names: Iterable[str] = (),
        tls: TlsMaterial | None = None,
        interceptors: Sequence[aio.ServerInterceptor] = (),
        lifespan: Lifespan | None = None,
    ) -> None:
        self.settings = settings
        self._registrars = tuple(registrars)
        self._service_names = tuple(service_names)
        # Load TLS eagerly so misconfiguration fails before any port is bound.
        self._tls = tls or TlsMaterial.from_dir(settings.tls_dir)
        self._principals = PrincipalVerifier(self._tls.ca)
        self._extra_interceptors = tuple(interceptors)
        self._lifespan = lifespan or contextlib.nullcontext
        self.health = health_aio.HealthServicer()
        self._server: aio.Server | None = None
        self._stopping: asyncio.Event | None = None
        self.port: int | None = None

    async def start(self) -> int:
        if self._server is not None:
            raise RuntimeError("server already started")
        s = self.settings
        limit = s.max_message_bytes
        server = aio.server(
            interceptors=(ServerPolicyInterceptor(s.allowed_peers, self._principals), *self._extra_interceptors),
            maximum_concurrent_rpcs=s.max_concurrent_rpcs,
            options=(
                ("grpc.max_receive_message_length", limit),
                ("grpc.max_send_message_length", limit),
                ("grpc.keepalive_time_ms", 30_000),
                ("grpc.keepalive_timeout_ms", 10_000),
                ("grpc.http2.min_recv_ping_interval_without_data_ms", 10_000),
                ("grpc.max_connection_age_grace_ms", int(s.shutdown_grace_seconds * 1000)),
                ("grpc.so_reuseport", 0),
            ),
        )
        health_pb2_grpc.add_HealthServicer_to_server(self.health, server)
        for register in self._registrars:
            register(server)
        port = server.add_secure_port(f"{s.bind_host}:{s.port}", server_credentials(self._tls))
        if port == 0:
            raise RuntimeError(f"could not bind {s.bind_host}:{s.port}")
        await server.start()
        self._server = server
        self.port = port
        self._stopping = asyncio.Event()
        for name in (OVERALL, s.service_name, *self._service_names):
            await self.health.set(name, health_pb2.HealthCheckResponse.SERVING)
        log.info("listening on %s:%d with mutual TLS", s.bind_host, port)
        return port

    async def stop(self, grace: float | None = None) -> None:
        """Report NOT_SERVING, drain in-flight RPCs within the grace period, stop."""
        if self._server is None:
            return
        grace = self.settings.shutdown_grace_seconds if grace is None else grace
        log.info("graceful shutdown started (grace %.1fs)", grace)
        await self.health.enter_graceful_shutdown()
        await self._server.stop(grace)
        self._server = None
        if self._stopping:
            self._stopping.set()
        log.info("gRPC server stopped")

    async def wait_for_termination(self) -> None:
        if self._stopping is None:
            raise RuntimeError("server not started")
        await self._stopping.wait()

    async def serve(self) -> None:
        """Start, then stop gracefully on SIGTERM or SIGINT."""
        async with self._lifespan():
            await self._serve()

    async def _serve(self) -> None:
        await self.start()
        loop = asyncio.get_running_loop()
        trigger = asyncio.Event()
        _install_signal_handlers(loop, trigger)
        waiter = asyncio.create_task(self.wait_for_termination())
        signalled = asyncio.create_task(trigger.wait())
        done, pending = await asyncio.wait({waiter, signalled}, return_when=asyncio.FIRST_COMPLETED)
        for task in pending:
            task.cancel()
        if signalled in done:
            await self.stop()


def _install_signal_handlers(loop: asyncio.AbstractEventLoop, trigger: asyncio.Event) -> None:
    for sig in (signal.SIGTERM, signal.SIGINT):
        try:
            loop.add_signal_handler(sig, trigger.set)
        except (NotImplementedError, RuntimeError):
            # Windows event loops lack add_signal_handler; development fallback.
            signal.signal(sig, lambda *_: loop.call_soon_threadsafe(trigger.set))


def run(
    registrars: Sequence[Registrar] = (),
    *,
    service_names: Iterable[str] = (),
    settings: ServiceSettings | None = None,
    expected_service: str | None = None,
    lifespan: Lifespan | None = None,
) -> None:
    """Process entrypoint for a domain service: configure, serve, exit cleanly.

    ``expected_service`` pins the entrypoint to one service so an image cannot
    be started under another service's name, port or identity. Configuration
    errors exit with status 2 and a single line on stderr (no traceback).
    """
    try:
        settings = settings or ServiceSettings.from_env()
        if expected_service is not None and settings.service_name != expected_service:
            raise ConfigurationError(
                f"this entrypoint serves {expected_service!r}, "
                f"not CIRCLEUP_SERVICE_NAME={settings.service_name!r}"
            )
        configure_logging(settings.service_name, settings.log_level, json_format=settings.log_json)
        configure_tracing(settings.service_name)
        service = GrpcService(settings, registrars, service_names=service_names, lifespan=lifespan)
    except ConfigurationError as exc:
        print(f"configuration error: {exc}", file=sys.stderr, flush=True)
        raise SystemExit(2) from None
    asyncio.run(service.serve())
