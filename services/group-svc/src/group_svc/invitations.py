"""Single-use invitation tokens.

A token is 256 random bits. The database keeps only its SHA-256 hash, so neither a leaked backup nor a
log can be used to join a group. The row binds the token to one group, one inviter, one channel and one expiry.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import os
import secrets
import uuid
from collections.abc import Mapping
from dataclasses import dataclass

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from circleup_grpc import ConfigurationError, FailedPrecondition, NotFound, ServiceError

from .models import Invitation

LIFETIME_VARIABLE = "CIRCLEUP_GROUP_INVITATION_HOURS"
DEFAULT_LIFETIME = dt.timedelta(days=7)


def lifetime_from_env(environ: Mapping[str, str] | None = None) -> dt.timedelta:
    raw = (os.environ if environ is None else environ).get(LIFETIME_VARIABLE, "").strip()
    if not raw:
        return DEFAULT_LIFETIME
    if not (raw.isascii() and raw.isdigit() and 1 <= int(raw) <= 720):
        raise ConfigurationError(f"{LIFETIME_VARIABLE} must be a whole number from 1 to 720")
    return dt.timedelta(hours=int(raw))


def hash_token(token: str) -> bytes:
    return hashlib.sha256(token.encode()).digest()


def invalid() -> ServiceError:
    """The same answer for an unknown, used, declined or withdrawn token."""
    return NotFound("The invitation is not valid", reason="INVITATION_INVALID")


async def issue(session: AsyncSession, group_id: uuid.UUID, inviter_account_id: str,
                lifetime: dt.timedelta) -> tuple[Invitation, str]:
    """Record a link invitation. The token is returned here and can never be read again."""
    token = secrets.token_urlsafe(32)
    now = (await session.execute(select(func.now()))).scalar_one()
    invitation = Invitation(invitation_id=uuid.uuid4(), group_id=group_id, inviter_account_id=inviter_account_id,
                            channel="LINK", status="PENDING", token_hash=hash_token(token), create_time=now,
                            expire_time=now + lifetime)
    session.add(invitation)
    await session.flush()
    return invitation, token


@dataclass(frozen=True)
class Found:
    invitation: Invitation
    expired: bool

    def require_open(self) -> Invitation:
        if self.invitation.status != "PENDING":
            raise invalid()
        if self.expired:
            raise FailedPrecondition("The invitation has expired", reason="INVITATION_EXPIRED")
        return self.invitation

    def answered_by(self, account_id: str, status: str) -> bool:
        """True if this account already gave this answer, so a repeated request changes nothing."""
        return self.invitation.status == status and self.invitation.responder_account_id == account_id


async def find(session: AsyncSession, token: str, *, lock: bool = False) -> Found:
    # clock_timestamp: a transaction that waited for a lock must not accept a token that expired meanwhile.
    query = select(Invitation, Invitation.expire_time <= func.clock_timestamp()).where(Invitation.token_hash == hash_token(token))
    row = (await session.execute(query.with_for_update() if lock else query)).one_or_none()
    if row is None:
        raise invalid()
    return Found(row[0], row[1])


def answer(invitation: Invitation, account_id: str, status: str) -> None:
    invitation.status, invitation.responder_account_id = status, account_id
    invitation.respond_time = func.clock_timestamp()
