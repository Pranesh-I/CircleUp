"""Generic endpoint: JSON over HTTP in, one gRPC call, JSON out."""
from __future__ import annotations

import json
from collections.abc import Awaitable, Callable
from typing import Any

import grpc
from google.protobuf import json_format
from google.protobuf.descriptor import FieldDescriptor
from google.protobuf.message import Message
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from circleup_grpc.context import idempotency_key_var
from circleup_grpc.interceptors import valid_request_id

from .auth import authenticate
from .errors import ApiError, from_rpc_error, invalid
from .routes import Route


async def _read_body(request: Request, limit: int) -> bytes:
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > limit:
            raise invalid("Request body is too large", 413)
    return bytes(body)


def _reject_constant(name: str) -> None:
    raise ValueError(f"{name} is not valid JSON")


async def _body_fields(request: Request, route: Route, limit: int) -> dict[str, Any]:
    raw = await _read_body(request, limit)
    if not route.has_body:
        if raw.strip() not in (b"", b"{}"):
            raise invalid("This operation takes no request body")
        return {}
    if request.headers.get("content-type", "").partition(";")[0].strip().lower() != "application/json":
        raise invalid("Content-Type must be application/json", 415)
    try:
        data = json.loads(raw, parse_constant=_reject_constant)
    except (ValueError, RecursionError):
        raise invalid("Request body is not valid JSON") from None
    if not isinstance(data, dict):
        raise invalid("Request body must be a JSON object")
    return data


def _query_fields(request: Request, route: Route) -> dict[str, Any]:
    fields: dict[str, Any] = {}
    for name in request.query_params:
        field = route.free_fields.get(name)
        if field is None or route.has_body:
            raise invalid(f"Unknown query parameter: {name[:64]}")
        values: list[Any] = request.query_params.getlist(name)
        if field.type == FieldDescriptor.TYPE_BOOL:
            if not set(values) <= {"true", "false"}:
                raise invalid(f"{name} must be true or false")
            values = [v == "true" for v in values]
        if field.is_repeated:
            fields[name] = values
        elif len(values) == 1:
            fields[name] = values[0]
        else:
            raise invalid(f"{name} may be given only once")
    return fields


async def build_request(request: Request, route: Route, limit: int) -> Message:
    fields = _query_fields(request, route)
    if route.http_method != "GET":
        fields |= await _body_fields(request, route, limit)
    unknown = [name for name in fields if name not in route.free_fields]
    if unknown:
        # Also refuses path parameters in the body, so the two cannot disagree.
        raise invalid(f"Unknown field: {unknown[0][:64]}")
    try:
        return json_format.ParseDict(fields | request.path_params, route.request_class(), max_recursion_depth=20)
    except (json_format.ParseError, RecursionError, ValueError) as error:
        # Describes only what this client sent.
        raise invalid(f"Invalid request: {str(error)[:200]}") from None


def endpoint(route: Route, limit: int) -> Callable[[Request], Awaitable[Response]]:
    async def handle(request: Request) -> Response:
        # Authenticate before reading the body, so strangers cannot make us parse.
        await authenticate(request, allows_unregistered=route.allows_unregistered)
        key = request.headers.get("idempotency-key")
        if key is not None and not valid_request_id(key):
            raise invalid("Idempotency-Key must be 1 to 128 letters, digits, '.', '_' or '-'")
        if key is None and route.requires_idempotency_key:
            raise ApiError(400, "INVALID_ARGUMENT", "IDEMPOTENCY_KEY_REQUIRED", "Idempotency-Key is required")
        idempotency_key_var.set(key)
        message = await build_request(request, route, limit)
        reply = await request.app.state.backends.call(route.service, route.grpc_path, message, route.response_class)
        content = json_format.MessageToDict(reply, always_print_fields_with_no_presence=True)
        return JSONResponse(content, route.status, {"Cache-Control": "no-store"})

    return handle


async def rpc_failure(request: Request, exc: Exception) -> JSONResponse:
    from .errors import error_response

    assert isinstance(exc, grpc.aio.AioRpcError)  # noqa: S101 - registered for this type only
    error = from_rpc_error(exc)
    return error_response(error.status, error.code, error.reason, error.message)
