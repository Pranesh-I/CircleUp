"""Server interceptor applying CircleUp's cross-cutting RPC policy.

For every RPC, in order:

1. Request correlation: accept a well-formed ``x-request-id`` or generate one,
   bind it for logging and echo it in trailing metadata.
2. Workload authorization: the transport has already required a client
   certificate signed by the CircleUp CA. Domain methods additionally require
   the peer's ``spiffe://circleup.local/<workload>`` URI SAN to be in the
   service allowlist, and to be a caller of that method in its contract: only
   the gateway for public methods, only the ``callers`` option for internal
   ones. Certificate trust alone is not authorization. Health
   methods are open to any CA-verified workload so probes can use their own
   identity.
3. Actor: a signed principal is verified and becomes the current actor. A
   public method is refused without one, and without a registered account unless
   its contract says AUTH_POLICY_SUBJECT. An internal method may be called
   without a user, but never with an invalid principal. What the actor may do
   remains the handler's responsibility. A method whose contract
   requires an idempotency key is refused without one.
4. Error mapping: :class:`~circleup_grpc.errors.ServiceError` becomes its
   status code with a public message and a machine-readable reason. Any other
   exception becomes ``INTERNAL`` with a generic message, logged server-side.
5. Access logging: method, peer workload, status code and duration only.
"""
from __future__ import annotations

import asyncio
import functools
import inspect
import logging
import re
import time
import uuid
from collections.abc import Awaitable, Callable, Iterable
from contextvars import Token
from typing import Any, TypeGuard

import grpc
from google.protobuf import descriptor_pool
from grpc import aio
from opentelemetry.trace import Span

from .context import PRINCIPAL_KEY, actor_var, idempotency_key_var
from .context import bind as bind_context
from .errors import ERROR_REASON_KEY, INTERNAL_MESSAGE, INTERNAL_REASON, ServiceError
from .observability import request_id_var
from .principal import PrincipalVerifier
from .registry import workload_from_spiffe_id
from .tracing import end_span, start_server_span

REQUEST_ID_KEY = "x-request-id"
HEALTH_SERVICE_PREFIX = "/grpc.health.v1.Health/"

_REQUEST_ID_PATTERN = re.compile(r"^[A-Za-z0-9._-]{1,128}$")
_PEER_URI_PROPERTIES = ("x509_uri", "peer_spiffe_id", "x509_subject_alternative_name")
_STATUS_BY_VALUE = {status.value[0]: status for status in grpc.StatusCode}

log = logging.getLogger("circleup_grpc.rpc")


def valid_request_id(value: object) -> TypeGuard[str]:
    return isinstance(value, str) and _REQUEST_ID_PATTERN.fullmatch(value) is not None


def peer_workloads(context: aio.ServicerContext) -> frozenset[str]:
    """Return the CircleUp workloads named by the peer certificate's URI SANs."""
    auth = context.auth_context() or {}
    uris: set[str] = set()
    for key in _PEER_URI_PROPERTIES:
        for value in auth.get(key, ()):
            text = value.decode("utf-8", "replace") if isinstance(value, bytes) else str(value)
            if text.startswith("spiffe://"):
                uris.add(text)
    if any(workload_from_spiffe_id(uri) is None for uri in uris):
        # A URI outside the CircleUp trust domain makes the identity ambiguous.
        return frozenset()
    return frozenset(w for w in map(workload_from_spiffe_id, uris) if w)


@functools.cache
def method_callers(method: str) -> frozenset[str] | None:
    """Workloads that may call ``/package.Service/Method``, or None if it is not a CircleUp contract."""
    service, _, name = method.lstrip("/").partition("/")
    try:
        rpc = descriptor_pool.Default().FindServiceByName(service).methods_by_name[name]
    except KeyError:
        return None
    try:
        from circleup.common.v1 import options_pb2
    except ImportError:
        return None  # no contracts are installed, so none can be served
    options: Any = rpc.GetOptions()
    if options.HasExtension(options_pb2.http):
        return frozenset({"api-gateway"})
    return frozenset(options.Extensions[options_pb2.callers])


@functools.cache
def requires_idempotency_key(method: str) -> bool:
    """True if the contract of ``/package.Service/Method`` refuses calls without an idempotency key."""
    if method_callers(method) is None:
        return False
    from circleup.common.v1 import options_pb2

    service, _, name = method.lstrip("/").partition("/")
    options: Any = descriptor_pool.Default().FindServiceByName(service).methods_by_name[name].GetOptions()
    return options.Extensions[options_pb2.http].idempotency_key_required


@functools.cache
def required_principal(method: str) -> str | None:
    """What a public method needs: ``account`` or ``subject``. None for an internal method."""
    if method_callers(method) is None:
        return None
    from circleup.common.v1 import options_pb2

    service, _, name = method.lstrip("/").partition("/")
    options: Any = descriptor_pool.Default().FindServiceByName(service).methods_by_name[name].GetOptions()
    if not options.HasExtension(options_pb2.http):
        return None
    return "subject" if options.Extensions[options_pb2.http].auth == options_pb2.AUTH_POLICY_SUBJECT else "account"


class _RpcRejected(Exception):
    def __init__(self, code: grpc.StatusCode, message: str, reason: str) -> None:
        super().__init__(message)
        self.code, self.message, self.reason = code, message, reason


class ServerPolicyInterceptor(aio.ServerInterceptor):
    def __init__(self, allowed_peers: Iterable[str], principals: PrincipalVerifier) -> None:
        self._allowed = frozenset(allowed_peers)
        self._principals = principals

    def _bind_actor(self, method: str, token: str) -> None:
        if token:
            actor_var.set(self._principals.verify(token))
        required, actor = required_principal(method), actor_var.get()
        if required and actor is None:
            raise _RpcRejected(grpc.StatusCode.UNAUTHENTICATED, "A signed principal is required", "UNAUTHENTICATED")
        if required == "account" and actor is not None and not actor.account_id:
            raise _RpcRejected(grpc.StatusCode.PERMISSION_DENIED, "An account is required", "ACCOUNT_NOT_REGISTERED")

    async def intercept_service(
        self,
        continuation: Callable[[grpc.HandlerCallDetails], Awaitable[Any]],
        handler_call_details: grpc.HandlerCallDetails,
    ) -> Any:
        handler = await continuation(handler_call_details)
        if handler is None:
            return None  # grpc reports UNIMPLEMENTED
        method = handler_call_details.method
        incoming = dict(handler_call_details.invocation_metadata or ())
        supplied_id = incoming.get(REQUEST_ID_KEY)
        supplied = supplied_id if isinstance(supplied_id, str) and valid_request_id(supplied_id) else None

        def begin(context: aio.ServicerContext) -> _Call:
            call = _Call(method, supplied or uuid.uuid4().hex)
            call.token = request_id_var.set(call.request_id)
            text = {k: v for k, v in incoming.items() if isinstance(v, str)}
            bind_context(text, context.time_remaining())
            call.span = start_server_span(method.lstrip("/"), text)
            workloads = peer_workloads(context)
            call.peer = ",".join(sorted(workloads)) or None
            if not method.startswith(HEALTH_SERVICE_PREFIX):
                if len(workloads) != 1:
                    raise _RpcRejected(
                        grpc.StatusCode.UNAUTHENTICATED,
                        "Workload identity required",
                        "PEER_IDENTITY_MISSING",
                    )
                if not workloads <= self._allowed:
                    raise _RpcRejected(
                        grpc.StatusCode.PERMISSION_DENIED,
                        "Workload is not authorized for this service",
                        "PEER_NOT_AUTHORIZED",
                    )
                callers = method_callers(method)
                if callers is not None and not workloads <= callers:
                    raise _RpcRejected(
                        grpc.StatusCode.PERMISSION_DENIED,
                        "Workload is not authorized for this method",
                        "PEER_NOT_AUTHORIZED",
                    )
                self._bind_actor(method, text.get(PRINCIPAL_KEY, ""))
                if requires_idempotency_key(method) and not valid_request_id(idempotency_key_var.get()):
                    raise _RpcRejected(
                        grpc.StatusCode.INVALID_ARGUMENT,
                        "An idempotency key is required",
                        "IDEMPOTENCY_KEY_REQUIRED",
                    )
            return call

        if handler.unary_unary:
            inner = handler.unary_unary

            async def unary_unary(request, context):
                call = None
                try:
                    call = begin(context)
                    return await inner(request, context)
                except BaseException as exc:  # noqa: BLE001 - mapped or re-raised below
                    await _fail(call, method, context, exc)
                finally:
                    _finish(call, context)

            return grpc.unary_unary_rpc_method_handler(
                unary_unary, handler.request_deserializer, handler.response_serializer
            )

        if handler.unary_stream:
            inner_stream = handler.unary_stream

            async def unary_stream(request, context):
                call = None
                try:
                    call = begin(context)
                    async for item in _as_async_iter(inner_stream(request, context)):
                        yield item
                except BaseException as exc:  # noqa: BLE001
                    await _fail(call, method, context, exc)
                finally:
                    _finish(call, context)

            return grpc.unary_stream_rpc_method_handler(
                unary_stream, handler.request_deserializer, handler.response_serializer
            )

        if handler.stream_unary:
            inner_su = handler.stream_unary

            async def stream_unary(request_iterator, context):
                call = None
                try:
                    call = begin(context)
                    return await inner_su(request_iterator, context)
                except BaseException as exc:  # noqa: BLE001
                    await _fail(call, method, context, exc)
                finally:
                    _finish(call, context)

            return grpc.stream_unary_rpc_method_handler(
                stream_unary, handler.request_deserializer, handler.response_serializer
            )

        inner_ss = handler.stream_stream

        async def stream_stream(request_iterator, context):
            call = None
            try:
                call = begin(context)
                async for item in _as_async_iter(inner_ss(request_iterator, context)):
                    yield item
            except BaseException as exc:  # noqa: BLE001
                await _fail(call, method, context, exc)
            finally:
                _finish(call, context)

        return grpc.stream_stream_rpc_method_handler(
            stream_stream, handler.request_deserializer, handler.response_serializer
        )


class _Call:
    __slots__ = ("method", "request_id", "peer", "started", "token", "reason", "logged", "span")

    def __init__(self, method: str, request_id: str) -> None:
        self.method = method
        self.request_id = request_id
        self.peer: str | None = None
        self.started = time.perf_counter()
        self.token: Token[str | None] | None = None
        self.reason: str | None = None
        self.logged = False
        self.span: Span | None = None


async def _as_async_iter(result):
    """Support async-generator handlers and coroutine handlers using context.write."""
    if inspect.isasyncgen(result) or hasattr(result, "__aiter__"):
        async for item in result:
            yield item
    elif inspect.isawaitable(result):
        await result
    else:
        for item in result:
            yield item


async def _fail(call: _Call | None, method: str, context: aio.ServicerContext, exc: BaseException) -> None:
    if isinstance(exc, (asyncio.CancelledError, aio.AbortError, GeneratorExit)):
        raise exc  # client cancellation or an explicit context.abort()
    request_id = call.request_id if call else uuid.uuid4().hex
    if isinstance(exc, _RpcRejected):
        code, message, reason = exc.code, exc.message, exc.reason
    elif isinstance(exc, ServiceError):
        code, message, reason = exc.status_code, exc.message, exc.reason
    elif isinstance(exc, NotImplementedError) and _status(context) == grpc.StatusCode.UNIMPLEMENTED:
        # Raised by the generated base servicer for a method that is not built yet.
        code, message, reason = grpc.StatusCode.UNIMPLEMENTED, "Not implemented", "NOT_IMPLEMENTED"
    elif isinstance(exc, Exception):
        code, message, reason = grpc.StatusCode.INTERNAL, INTERNAL_MESSAGE, INTERNAL_REASON
        log.error(
            "unhandled exception in RPC handler",
            exc_info=exc,
            extra={"rpc_method": method, "peer_workload": call.peer if call else None},
        )
    else:
        raise exc  # KeyboardInterrupt / SystemExit
    if call:
        call.reason = reason
    await context.abort(
        code,
        f"{message} (request_id={request_id})",
        trailing_metadata=((REQUEST_ID_KEY, request_id), (ERROR_REASON_KEY, reason)),
    )


def _status(context: aio.ServicerContext) -> grpc.StatusCode:
    code = context.code()
    # grpc.aio's Cython context may report the status as a raw integer.
    return _STATUS_BY_VALUE.get(code, grpc.StatusCode.UNKNOWN) if isinstance(code, int) else code or grpc.StatusCode.OK


def _finish(call: _Call | None, context: aio.ServicerContext) -> None:
    if call is None or call.logged:
        return
    call.logged = True
    code = _status(context)
    if code == grpc.StatusCode.OK:
        # Error paths already sent the request ID with context.abort().
        context.set_trailing_metadata(((REQUEST_ID_KEY, call.request_id),))
    name = code.name
    log.log(
        logging.WARNING if name == "INTERNAL" else logging.INFO,
        "rpc completed",
        extra={
            "rpc_method": call.method,
            "grpc_code": name,
            "duration_ms": round((time.perf_counter() - call.started) * 1000, 2),
            "peer_workload": call.peer,
            "error_reason": call.reason,
        },
    )
    if call.span is not None:
        call.span.set_attribute("circleup.peer", call.peer or "")
        end_span(call.span, name)
    if call.token is not None:
        try:
            request_id_var.reset(call.token)
        except ValueError:
            pass  # a streaming handler resumed in a different context; nothing to restore
