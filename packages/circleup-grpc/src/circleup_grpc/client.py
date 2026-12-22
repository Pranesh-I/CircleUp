"""mTLS client channels for calling another CircleUp domain service.

Every channel applies the same policy, so callers only write
``await GroupServiceStub(channel).GetGroup(request)``:

- a unary call without a timeout gets DEFAULT_TIMEOUT_SECONDS, and no call made
  while serving an RPC outlives that RPC's own deadline;
- request ID, actor, idempotency key and trace context are passed on;
- methods declared ``NO_SIDE_EFFECTS`` in the contract are retried on
  UNAVAILABLE, at most MAX_ATTEMPTS in total, inside the original deadline.
"""
from __future__ import annotations

import asyncio
import importlib
import json
import time
from collections.abc import Callable, Sequence
from typing import Any

from google.protobuf.descriptor_pb2 import MethodOptions
from grpc import aio

from .context import context_metadata, deadline_var
from .errors import DeadlineExceeded
from .interceptors import REQUEST_ID_KEY
from .observability import request_id_var
from .registry import SERVICE_PORTS
from .tls import TlsMaterial, channel_credentials
from .tracing import end_span, start_client_span

#: Deadline for unary calls that do not set their own.
DEFAULT_TIMEOUT_SECONDS = 5.0
#: Total tries for a retryable method, including the first.
MAX_ATTEMPTS = 3

_recording: set[asyncio.Future[None]] = set()  # keeps short-lived tasks referenced


def secure_channel(
    service: str,
    tls: TlsMaterial,
    *,
    host: str | None = None,
    port: int | None = None,
    options: Sequence[tuple[str, object]] = (),
    retries: bool = True,
) -> aio.Channel:
    """Open an mTLS channel to ``service``, verifying its certificate DNS name.

    ``host``/``port`` default to the Compose service name and registry port.
    When connecting through another address (e.g. 127.0.0.1 in a health
    probe), the server certificate is still verified against ``service``.
    """
    if service not in SERVICE_PORTS:
        raise ValueError(f"unknown service {service!r}")
    target = f"{host or service}:{port or SERVICE_PORTS[service]}"
    channel_options: list[tuple[str, object]] = [
        ("grpc.enable_retries", int(retries)),
        # Never let DNS TXT records change the policy below.
        ("grpc.service_config_disable_resolution", 1),
        # Recover quickly after a service restarts; the default backs off to 2 minutes.
        ("grpc.initial_reconnect_backoff_ms", 200),
        ("grpc.min_reconnect_backoff_ms", 1_000),
        ("grpc.max_reconnect_backoff_ms", 5_000),
        # Notice a dead peer during long streams.
        ("grpc.keepalive_time_ms", 30_000),
        ("grpc.keepalive_timeout_ms", 10_000),
    ]
    if retries:
        channel_options.append(("grpc.service_config", retry_config(service)))
    channel_options.extend(options)
    if host and host != service:
        channel_options.append(("grpc.ssl_target_name_override", service))
    return aio.secure_channel(target, channel_credentials(tls), options=channel_options,
                              interceptors=[_UnaryPolicy(), _StreamPolicy()])


def retry_config(service: str) -> str:
    """gRPC service config that retries only the contract's side-effect-free methods."""
    domain = service.removesuffix("-svc")
    contract = importlib.import_module(f"circleup.{domain}.v1.{domain}_pb2").DESCRIPTOR
    safe = [
        {"service": definition.full_name, "method": method.name}
        for definition in contract.services_by_name.values()
        for method in definition.methods
        if method.GetOptions().idempotency_level == MethodOptions.NO_SIDE_EFFECTS and not method.server_streaming
    ]
    config: dict[str, Any] = {
        # Stop retrying altogether while most calls are failing.
        "retryThrottling": {"maxTokens": 20, "tokenRatio": 0.2},
        "methodConfig": [{"name": safe, "retryPolicy": {
            "maxAttempts": MAX_ATTEMPTS, "initialBackoff": "0.1s", "maxBackoff": "1s", "backoffMultiplier": 2,
            "retryableStatusCodes": ["UNAVAILABLE"]}}] if safe else [],
    }
    return json.dumps(config)


def outgoing_metadata(extra: Sequence[tuple[str, str]] = ()) -> tuple[tuple[str, str], ...]:
    """Metadata that propagates the request ID, actor and idempotency key downstream."""
    request_id = request_id_var.get()
    base = ((REQUEST_ID_KEY, request_id),) if request_id else ()
    return (*base, *context_metadata(), *extra)


def _apply_policy(details: aio.ClientCallDetails, default: float | None) -> tuple[aio.ClientCallDetails, Callable[[Any], None]]:
    timeout = default if details.timeout is None else details.timeout
    deadline = deadline_var.get()
    if deadline is not None:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise DeadlineExceeded("The caller's deadline has passed")
        timeout = remaining if timeout is None else min(timeout, remaining)
    method = details.method.decode() if isinstance(details.method, bytes) else details.method
    given = list(details.metadata or ())
    automatic = dict(outgoing_metadata())
    span = start_client_span(method.lstrip("/"), automatic)
    present = {key for key, _ in given}
    metadata = aio.Metadata(*given, *((k, v) for k, v in automatic.items() if k not in present))

    def finish(call: Any) -> None:
        async def record() -> None:
            end_span(span, (await call.code()).name)  # already done, so this does not wait

        task = asyncio.ensure_future(record())
        _recording.add(task)
        task.add_done_callback(_recording.discard)

    return aio.ClientCallDetails(details.method, timeout, metadata, details.credentials, details.wait_for_ready), finish


class _UnaryPolicy(aio.UnaryUnaryClientInterceptor):
    async def intercept_unary_unary(self, continuation, client_call_details, request):
        details, finish = _apply_policy(client_call_details, DEFAULT_TIMEOUT_SECONDS)
        call = await continuation(details, request)
        call.add_done_callback(finish)
        return call


class _StreamPolicy(aio.UnaryStreamClientInterceptor):
    """Streams may be long-lived, so they have no default deadline."""

    async def intercept_unary_stream(self, continuation, client_call_details, request):
        details, finish = _apply_policy(client_call_details, None)
        call = await continuation(details, request)
        call.add_done_callback(finish)
        return call


__all__ = ["DEFAULT_TIMEOUT_SECONDS", "MAX_ATTEMPTS", "outgoing_metadata", "secure_channel"]
