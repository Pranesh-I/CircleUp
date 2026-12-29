"""Domain error model and its mapping to gRPC status codes.

Handlers raise a :class:`ServiceError` subclass for expected failures. The
server interceptor converts it to the matching status code, sends the error's
public message and a stable machine-readable ``reason`` in trailing metadata.
Any other exception becomes ``INTERNAL`` with a generic message: exception
text, stack traces and request data never reach the caller.
"""
from __future__ import annotations

import re

import grpc

#: Trailing-metadata key carrying the stable machine-readable error reason.
ERROR_REASON_KEY = "circleup-error-reason"

INTERNAL_MESSAGE = "Internal error"
INTERNAL_REASON = "INTERNAL"

_REASON_PATTERN = re.compile(r"^[A-Z][A-Z0-9_]{0,63}$")
_MAX_MESSAGE_LENGTH = 512


class ConfigurationError(Exception):
    """Invalid or incomplete service configuration; the process must not start."""


class ServiceError(Exception):
    """Expected, caller-visible failure.

    ``message`` must be safe to show the calling workload: no secrets, tokens,
    personal data or internal identifiers beyond what the caller supplied.
    """

    status_code: grpc.StatusCode = grpc.StatusCode.UNKNOWN
    default_reason: str = "UNKNOWN"

    def __init__(self, message: str, *, reason: str | None = None) -> None:
        if not message or len(message) > _MAX_MESSAGE_LENGTH:
            raise ValueError("error message must be 1-512 characters")
        reason = reason or self.default_reason
        if not _REASON_PATTERN.fullmatch(reason):
            raise ValueError("error reason must be UPPER_SNAKE_CASE, at most 64 characters")
        super().__init__(message)
        self.message = message
        self.reason = reason


class InvalidArgument(ServiceError):
    status_code = grpc.StatusCode.INVALID_ARGUMENT
    default_reason = "INVALID_ARGUMENT"


class NotFound(ServiceError):
    status_code = grpc.StatusCode.NOT_FOUND
    default_reason = "NOT_FOUND"


class AlreadyExists(ServiceError):
    status_code = grpc.StatusCode.ALREADY_EXISTS
    default_reason = "ALREADY_EXISTS"


class Unauthenticated(ServiceError):
    status_code = grpc.StatusCode.UNAUTHENTICATED
    default_reason = "UNAUTHENTICATED"


class PermissionDenied(ServiceError):
    status_code = grpc.StatusCode.PERMISSION_DENIED
    default_reason = "PERMISSION_DENIED"


class FailedPrecondition(ServiceError):
    """The system is not in a state required for the operation (e.g. a rule)."""

    status_code = grpc.StatusCode.FAILED_PRECONDITION
    default_reason = "FAILED_PRECONDITION"


class Conflict(ServiceError):
    """Concurrency conflict (e.g. stale revision); the caller may retry."""

    status_code = grpc.StatusCode.ABORTED
    default_reason = "CONFLICT"


class ResourceExhausted(ServiceError):
    """A quota or configured limit was reached."""

    status_code = grpc.StatusCode.RESOURCE_EXHAUSTED
    default_reason = "RESOURCE_EXHAUSTED"


class Unavailable(ServiceError):
    """A dependency is temporarily unavailable; safe to retry with backoff."""

    status_code = grpc.StatusCode.UNAVAILABLE
    default_reason = "UNAVAILABLE"


class DeadlineExceeded(ServiceError):
    status_code = grpc.StatusCode.DEADLINE_EXCEEDED
    default_reason = "DEADLINE_EXCEEDED"


def error_reason(error: grpc.RpcError) -> str | None:
    """Client helper: return the CircleUp error reason from a failed call."""
    metadata = getattr(error, "trailing_metadata", None)
    if not callable(metadata):
        return None
    for key, value in metadata() or ():
        if key == ERROR_REASON_KEY:
            return value
    return None
