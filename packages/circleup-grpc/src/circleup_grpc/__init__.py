"""Shared gRPC platform for CircleUp domain services (CU-012)."""
from .client import DEFAULT_TIMEOUT_SECONDS, outgoing_metadata, secure_channel
from .config import ServiceSettings
from .context import Actor, current_actor
from .errors import (
    AlreadyExists,
    ConfigurationError,
    Conflict,
    DeadlineExceeded,
    FailedPrecondition,
    InvalidArgument,
    NotFound,
    PermissionDenied,
    ResourceExhausted,
    ServiceError,
    Unauthenticated,
    Unavailable,
    error_reason,
)
from .principal import PrincipalSigner
from .registry import SERVICE_PORTS
from .server import GrpcService, run
from .tls import TlsMaterial

__version__ = "0.1.0"

__all__ = [
    "DEFAULT_TIMEOUT_SECONDS",
    "SERVICE_PORTS",
    "Actor",
    "AlreadyExists",
    "ConfigurationError",
    "Conflict",
    "DeadlineExceeded",
    "FailedPrecondition",
    "GrpcService",
    "InvalidArgument",
    "NotFound",
    "PermissionDenied",
    "PrincipalSigner",
    "ResourceExhausted",
    "ServiceError",
    "ServiceSettings",
    "TlsMaterial",
    "Unauthenticated",
    "Unavailable",
    "current_actor",
    "error_reason",
    "outgoing_metadata",
    "run",
    "secure_channel",
]
