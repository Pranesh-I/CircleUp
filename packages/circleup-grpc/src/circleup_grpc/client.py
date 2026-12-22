"""mTLS client channels for calling another CircleUp domain service."""
from __future__ import annotations

from collections.abc import Sequence

from grpc import aio

from .context import context_metadata
from .interceptors import REQUEST_ID_KEY
from .observability import request_id_var
from .registry import SERVICE_PORTS
from .tls import TlsMaterial, channel_credentials

#: Default per-call deadline; every outbound call should carry a deadline.
DEFAULT_TIMEOUT_SECONDS = 5.0


def secure_channel(
    service: str,
    tls: TlsMaterial,
    *,
    host: str | None = None,
    port: int | None = None,
    options: Sequence[tuple[str, object]] = (),
) -> aio.Channel:
    """Open an mTLS channel to ``service``, verifying its certificate DNS name.

    ``host``/``port`` default to the Compose service name and registry port.
    When connecting through another address (e.g. 127.0.0.1 in a health
    probe), the server certificate is still verified against ``service``.
    """
    if service not in SERVICE_PORTS:
        raise ValueError(f"unknown service {service!r}")
    target = f"{host or service}:{port or SERVICE_PORTS[service]}"
    channel_options = list(options)
    if host and host != service:
        channel_options.append(("grpc.ssl_target_name_override", service))
    return aio.secure_channel(target, channel_credentials(tls), options=channel_options)


def outgoing_metadata(extra: Sequence[tuple[str, str]] = ()) -> tuple[tuple[str, str], ...]:
    """Metadata that propagates the request ID, actor and idempotency key downstream."""
    request_id = request_id_var.get()
    base = ((REQUEST_ID_KEY, request_id),) if request_id else ()
    return (*base, *context_metadata(), *extra)


__all__ = ["DEFAULT_TIMEOUT_SECONDS", "outgoing_metadata", "secure_channel"]
