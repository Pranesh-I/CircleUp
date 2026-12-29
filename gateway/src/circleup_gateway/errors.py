"""The gateway's single error format and its mapping from gRPC failures."""
from __future__ import annotations

import re

import grpc
from starlette.requests import Request
from starlette.responses import JSONResponse

from circleup_grpc import error_reason
from circleup_grpc.observability import request_id_var

HTTP_STATUS = {
    grpc.StatusCode.INVALID_ARGUMENT: 400,
    grpc.StatusCode.OUT_OF_RANGE: 400,
    grpc.StatusCode.UNAUTHENTICATED: 401,
    grpc.StatusCode.PERMISSION_DENIED: 403,
    grpc.StatusCode.NOT_FOUND: 404,
    grpc.StatusCode.ALREADY_EXISTS: 409,
    grpc.StatusCode.ABORTED: 409,
    grpc.StatusCode.FAILED_PRECONDITION: 422,
    grpc.StatusCode.RESOURCE_EXHAUSTED: 429,
    grpc.StatusCode.UNIMPLEMENTED: 501,
    grpc.StatusCode.UNAVAILABLE: 503,
    grpc.StatusCode.DEADLINE_EXCEEDED: 504,
}
_GENERIC = {
    grpc.StatusCode.RESOURCE_EXHAUSTED: "Too many requests",
    grpc.StatusCode.UNIMPLEMENTED: "Not implemented",
    grpc.StatusCode.UNAVAILABLE: "Service temporarily unavailable",
    grpc.StatusCode.DEADLINE_EXCEEDED: "The request took too long",
}
_REQUEST_ID_SUFFIX = re.compile(r" \(request_id=[^)]*\)$")


class ApiError(Exception):
    """A failure the gateway itself detects; the message is shown to the client."""

    def __init__(self, status: int, code: str, reason: str, message: str, *, retry_after: int | None = None) -> None:
        super().__init__(message)
        #: Seconds after which it makes sense to ask again.
        self.retry_after = retry_after
        self.status, self.code, self.reason, self.message = status, code, reason, message


def invalid(message: str, status: int = 400) -> ApiError:
    return ApiError(status, "INVALID_ARGUMENT", "INVALID_ARGUMENT", message)


def error_response(status: int, code: str, reason: str, message: str) -> JSONResponse:
    headers = {"Cache-Control": "no-store"}
    if status == 401:
        headers["WWW-Authenticate"] = "Bearer"
    body = {"code": code, "reason": reason, "message": message, "requestId": request_id_var.get() or ""}
    return JSONResponse({"error": body}, status, headers)


def internal_error() -> JSONResponse:
    return error_response(500, "INTERNAL", "INTERNAL", "Internal error")


async def unhandled(request: Request, exc: Exception) -> JSONResponse:
    return internal_error()


def from_rpc_error(error: grpc.aio.AioRpcError) -> ApiError:
    code, reason = error.code(), error_reason(error)
    if reason and reason.startswith("PEER_"):
        # The gateway's own certificate or the service allowlist is wrong. That
        # is an operations problem, not the client's credentials.
        return ApiError(500, "INTERNAL", "INTERNAL", "Internal error")
    if code not in HTTP_STATUS:
        return ApiError(500, "INTERNAL", "INTERNAL", "Internal error")
    if reason is None:
        # Produced by the transport, whose details can contain private addresses.
        generic = _GENERIC.get(code)
        if generic is None:
            return ApiError(500, "INTERNAL", "INTERNAL", "Internal error")
        reasons = {grpc.StatusCode.UNIMPLEMENTED: "NOT_IMPLEMENTED"}
        return ApiError(HTTP_STATUS[code], code.name, reasons.get(code, code.name), generic)
    message = _REQUEST_ID_SUFFIX.sub("", error.details() or "") or "Request failed"
    return ApiError(HTTP_STATUS[code], code.name, reason, message)
