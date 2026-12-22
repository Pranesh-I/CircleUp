"""Who a request acts for. Set from trusted metadata, never from request fields.

The gateway authenticates the client and sends the actor as call metadata.
Services pass it on when they call each other. Only allowlisted workloads can
reach a service, so the metadata is as trustworthy as the caller's certificate.
"""
from __future__ import annotations

import contextvars
import time
from dataclasses import dataclass

from .errors import Unauthenticated

ACTOR_ID_KEY = "circleup-actor-id"
ACTOR_SUBJECT_KEY = "circleup-actor-subject"
IDEMPOTENCY_KEY = "circleup-idempotency-key"


#: time.monotonic() value at which the RPC being served expires, if it has a deadline.
#: Work that should outlive the RPC must run in ``contextvars.Context()``.
deadline_var: contextvars.ContextVar[float | None] = contextvars.ContextVar("circleup_deadline", default=None)


@dataclass(frozen=True)
class Actor:
    #: Empty while the signed-in subject has not registered an account.
    account_id: str
    subject: str = ""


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
    pairs = [(ACTOR_ID_KEY, actor.account_id), (ACTOR_SUBJECT_KEY, actor.subject)] if actor else []
    if key:
        pairs.append((IDEMPOTENCY_KEY, key))
    return tuple((name, value) for name, value in pairs if value)


def bind(metadata: dict[str, str], remaining: float | None = None) -> None:
    """Set the context for one incoming call; absent metadata clears it."""
    account_id, subject = metadata.get(ACTOR_ID_KEY, ""), metadata.get(ACTOR_SUBJECT_KEY, "")
    actor_var.set(Actor(account_id, subject) if account_id or subject else None)
    idempotency_key_var.set(metadata.get(IDEMPOTENCY_KEY))
    deadline_var.set(None if remaining is None else time.monotonic() + remaining)
