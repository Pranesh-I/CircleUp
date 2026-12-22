"""W3C trace context and optional OTLP export.

Trace IDs always exist and appear in logs. Spans leave the process only when the
standard OTEL_EXPORTER_OTLP_ENDPOINT variable is set. Spans carry method names,
status codes and workload names, never payloads or identifiers.
"""
from __future__ import annotations

import os
from collections.abc import Mapping, MutableMapping

from opentelemetry import context as otel_context
from opentelemetry import trace
from opentelemetry.trace import Span, SpanKind, Status, StatusCode
from opentelemetry.trace.propagation.tracecontext import TraceContextTextMapPropagator

_propagator = TraceContextTextMapPropagator()
#: Codes that mean the service failed, as opposed to refusing a request.
_FAILURES = frozenset({"UNKNOWN", "INTERNAL", "UNAVAILABLE", "DEADLINE_EXCEEDED", "DATA_LOSS", "UNIMPLEMENTED"})


def configure_tracing(service_name: str) -> None:
    """Install the process tracer provider. Call once from the entrypoint."""
    # Imported here so that short-lived tools such as the health probe stay fast.
    from opentelemetry.sdk.resources import Resource
    from opentelemetry.sdk.trace import TracerProvider

    provider = TracerProvider(resource=Resource.create({"service.name": service_name}))
    if os.environ.get("OTEL_EXPORTER_OTLP_ENDPOINT"):
        from opentelemetry.exporter.otlp.proto.grpc.trace_exporter import OTLPSpanExporter
        from opentelemetry.sdk.trace.export import BatchSpanProcessor

        provider.add_span_processor(BatchSpanProcessor(OTLPSpanExporter()))
    trace.set_tracer_provider(provider)


def start_server_span(name: str, metadata: Mapping[str, str]) -> Span:
    """Continue the caller's trace and make the new span current for this task."""
    parent = _propagator.extract(metadata, context=otel_context.Context())
    span = trace.get_tracer("circleup_grpc").start_span(name, context=parent, kind=SpanKind.SERVER)
    # Every RPC runs in its own task, so the context ends with it; no detach needed.
    otel_context.attach(trace.set_span_in_context(span))
    return span


def start_client_span(name: str, metadata: MutableMapping[str, str]) -> Span:
    span = trace.get_tracer("circleup_grpc").start_span(name, kind=SpanKind.CLIENT)
    _propagator.inject(metadata, context=trace.set_span_in_context(span))
    return span


def end_span(span: Span, code: str) -> None:
    span.set_attribute("rpc.system", "grpc")
    span.set_attribute("rpc.grpc.status_code_name", code)
    if code in _FAILURES:
        span.set_status(Status(StatusCode.ERROR, code))
    span.end()


def trace_ids() -> tuple[str, str] | None:
    """Current (trace ID, span ID) as lowercase hexadecimal, if any."""
    current = trace.get_current_span().get_span_context()
    return (f"{current.trace_id:032x}", f"{current.span_id:016x}") if current.is_valid else None
