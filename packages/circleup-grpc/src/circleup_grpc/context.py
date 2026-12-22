"""Who a request acts for. Set from a signed principal, never from request fields.

Identity signs the principal after checking the client's access token. The gateway
and the services pass it on as call metadata, and the server interceptor verifies it
(principal.py) before it sets the actor. No caller can name a user by itself.
"""
from __future__ import annotations

import contextvars
import time
from dataclasses import dataclass, field

from .errors import Unauthenticated

PRINCIPAL_KEY = "circleup-principal"
IDEMPOTENCY_KEY = "circleup-idempotency-key"


#: time.monotonic() value at which the RPC being served expires, if it has a deadline.
#: Work that should outlive the RPC must run in ``contextvars.Context()``.
deadline_var: contextvars.ContextVar[float | None] = contextvars.ContextVar("circleup_deadline", default=None)


@dataclass(frozen=True)
class Actor:
    #: Empty while the signed-in subject has not registered an account.
    account_id: str
    subject: str = ""
    #: The signed principal, passed on unchanged to other services. Never log it.
    token: str = field(default="", repr=False, compare=False)
    #: Contacts the identity provider verified, such as ``email:a@example.com``. Personal data, for
    #: registration only: Identity sets it for a subject without an account.
    verified_contacts: tuple[str, ...] = field(default=(), repr=False, compare=False)


actor_var: contextvars.ContextVar[Actor | None] = contextvars.ContextVar("circleup_actor", default=None)
idempotency_key_var: contextvars.ContextVar[str | None] = contextvars.ContextVar("circleup_idempotency", default=None)


def current_actor() -> Actor:
    """The account this call acts for; raises Unauthenticated without one."""
    actor = actor_var.get()
    if actor is None or not actor.account_id:
        raise Unauthenticated("An account is required")
    return actor


def context_metadata() -> tuple[tuple[str, str], ...]:
    actor, key = actor_var.get(), idempotency_key_var.get()
    pairs = [(PRINCIPAL_KEY, actor.token)] if actor else []
    if key:
        pairs.append((IDEMPOTENCY_KEY, key))
    return tuple((name, value) for name, value in pairs if value)


def bind(metadata: dict[str, str], remaining: float | None = None) -> None:
    """Set the context for one incoming call; absent metadata clears it. The interceptor sets the actor."""
    actor_var.set(None)
    idempotency_key_var.set(metadata.get(IDEMPOTENCY_KEY))
    deadline_var.set(None if remaining is None else time.monotonic() + remaining)
