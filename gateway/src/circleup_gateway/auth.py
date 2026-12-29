"""Client authentication. Identity decides; the gateway holds no account state."""
from __future__ import annotations

import re
from typing import Protocol

from starlette.requests import HTTPConnection

from circleup.identity.v1 import identity_pb2
from circleup_grpc.context import Actor, actor_var

from .backends import Backends
from .errors import ApiError
from .limits import RequestLimits

_BEARER = re.compile(r"[Bb]earer ([A-Za-z0-9._~+/=-]{1,8192})")


class Authenticator(Protocol):
    async def authenticate(self, token: str) -> identity_pb2.ResolvePrincipalResponse:
        """Return the principal for a valid token, with Identity's signature, or raise."""
        ...


class IdentityAuthenticator:
    def __init__(self, backends: Backends) -> None:
        self._backends = backends

    async def authenticate(self, token: str) -> identity_pb2.ResolvePrincipalResponse:
        reply = await self._backends.call(
            "identity-svc", "/circleup.identity.v1.IdentityService/ResolvePrincipal",
            identity_pb2.ResolvePrincipalRequest(access_token=token), identity_pb2.ResolvePrincipalResponse)
        assert isinstance(reply, identity_pb2.ResolvePrincipalResponse)  # noqa: S101 - narrows the type
        return reply


def _unauthenticated() -> ApiError:
    return ApiError(401, "UNAUTHENTICATED", "UNAUTHENTICATED", "Sign in to continue")


async def authenticate(connection: HTTPConnection, *, allows_unregistered: bool = False) -> Actor:
    """Authenticate a request or WebSocket and bind the actor for backend calls.

    Anything short of a confirmed active account is rejected. The services verify the
    signed principal themselves; the gateway cannot create one. It is valid for 60
    seconds, so a WebSocket that calls a public method later authenticates again.
    """
    match = _BEARER.fullmatch(connection.headers.get("authorization", ""))
    if match is None:
        raise _unauthenticated()
    authenticator: Authenticator = connection.app.state.authenticator
    reply = await authenticator.authenticate(match[1])
    principal = reply.principal
    if not principal.subject:
        raise _unauthenticated()
    limits: RequestLimits = connection.app.state.limits
    limits.count(principal.subject)
    if principal.account_id:
        if principal.status != identity_pb2.ACCOUNT_STATUS_ACTIVE:
            raise ApiError(403, "PERMISSION_DENIED", "ACCOUNT_NOT_ACTIVE", "This account is not active")
    elif not allows_unregistered:
        raise ApiError(403, "PERMISSION_DENIED", "ACCOUNT_NOT_REGISTERED", "Complete registration to continue")
    actor = Actor(principal.account_id, principal.subject, token=reply.signed_principal)
    actor_var.set(actor)
    return actor
