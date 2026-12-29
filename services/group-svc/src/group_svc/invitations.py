"""Single-use invitations, by link or to an address.

A token is 256 random bits. The database keeps only its SHA-256 hash, so neither a leaked backup nor a
log can be used to join a group. The row binds the token to one group, one inviter, one channel and one expiry.

An invitation to an address has no token. It is found by its ID, and only for the person whose verified contact
has the stored reference. For everybody else it does not exist.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import logging
import os
import secrets
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from sqlalchemy import ColumnElement, and_, delete, false, func, or_, select, update
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from circleup_grpc import (
    ConfigurationError,
    FailedPrecondition,
    InvalidArgument,
    NotFound,
    ResourceExhausted,
    ServiceError,
    Unavailable,
)

from .models import Group, Invitation, InvitationAttempt
from .store import parse_id, storable

log = logging.getLogger("group_svc.invitations")

LIFETIME_VARIABLE = "CIRCLEUP_GROUP_INVITATION_HOURS"
DEFAULT_LIFETIME = dt.timedelta(days=7)
ATTEMPT_WINDOW = dt.timedelta(hours=24)
PER_PERSON_VARIABLE = "CIRCLEUP_GROUP_INVITATIONS_PER_PERSON"
PER_GROUP_VARIABLE = "CIRCLEUP_GROUP_INVITATIONS_PER_GROUP"
#: The longest email address there can be.
ADDRESS_LENGTH = 320


@dataclass(frozen=True)
class Limits:
    """Requests to invite an address in any 24 hours. The defaults are approved for the MVP."""

    #: By one person, in all groups.
    per_person: int = 40
    #: In one group, by anybody.
    per_group: int = 30


def _whole_number(variable: str, default: int, highest: int, environ: Mapping[str, str] | None) -> int:
    raw = (os.environ if environ is None else environ).get(variable, "").strip()
    if not raw:
        return default
    if not (raw.isascii() and raw.isdigit() and 1 <= int(raw) <= highest):
        raise ConfigurationError(f"{variable} must be a whole number from 1 to {highest}")
    return int(raw)


def lifetime_from_env(environ: Mapping[str, str] | None = None) -> dt.timedelta:
    return dt.timedelta(hours=_whole_number(LIFETIME_VARIABLE, DEFAULT_LIFETIME // dt.timedelta(hours=1), 720, environ))


def limits_from_env(environ: Mapping[str, str] | None = None) -> Limits:
    return Limits(_whole_number(PER_PERSON_VARIABLE, Limits.per_person, 1000, environ),
                  _whole_number(PER_GROUP_VARIABLE, Limits.per_group, 1000, environ))


def hash_token(token: str) -> bytes:
    return hashlib.sha256(token.encode()).digest()


def invalid() -> ServiceError:
    """The same answer for an unknown, used, declined or withdrawn invitation, and for somebody else's."""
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


def clean_address(channel: str, address: str) -> str:
    """As Identity normalizes it. Identity decides whether it is valid."""
    address = address.strip().lower() if channel == "EMAIL" else address.strip()
    if not address or len(address) > ADDRESS_LENGTH or not storable(address):
        raise InvalidArgument("An address is required")
    return address


def masked(channel: str, address: str) -> str:
    if channel == "EMAIL":
        name, _, domain = address.partition("@")
        return f"{name[:1]}***@{domain}"
    return f"{address[:3]}***{address[-2:]}"


async def reserve(session: AsyncSession, account_id: str, group_id: uuid.UUID, limits: Limits) -> uuid.UUID:
    """Count one more request to invite an address, or refuse it. Commit before asking Identity.

    Simultaneous requests of one person or for one group wait here for each other, so none is missed.
    """
    await session.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(f"invite:{account_id}", 0))))
    await session.execute(select(Group.group_id).where(Group.group_id == group_id).with_for_update())
    start = func.clock_timestamp() - ATTEMPT_WINDOW
    for mine, limit in ((InvitationAttempt.account_id == account_id, limits.per_person),
                        (InvitationAttempt.group_id == group_id, limits.per_group)):
        count = await session.scalar(select(func.count()).select_from(InvitationAttempt).where(
            mine, InvitationAttempt.create_time > start))
        if (count or 0) >= limit:
            raise ResourceExhausted("Too many invitations were sent to addresses. Try again later, or share a link")
    # Only recent requests are needed.
    await session.execute(delete(InvitationAttempt).where(
        InvitationAttempt.account_id == account_id, InvitationAttempt.create_time <= start))
    attempt = InvitationAttempt(attempt_id=uuid.uuid4(), account_id=account_id, group_id=group_id,
                                create_time=func.clock_timestamp())
    session.add(attempt)
    await session.flush()
    return attempt.attempt_id


async def release(session: AsyncSession, attempt_id: uuid.UUID) -> None:
    """Identity gave no answer, so nothing was learned and the request does not count."""
    await session.execute(delete(InvitationAttempt).where(InvitationAttempt.attempt_id == attempt_id))


async def issue_to(session: AsyncSession, group_id: uuid.UUID, inviter_account_id: str, lifetime: dt.timedelta,
                   channel: str, address: str, reference: bytes) -> Invitation:
    """Record an invitation to an address. It replaces an open one of this group to the same address."""
    now = (await session.execute(select(func.now()))).scalar_one()
    try:
        await session.execute(update(Invitation).where(
            Invitation.group_id == group_id, Invitation.contact_reference == reference).values(**WITHDRAWN))
        invitation = Invitation(
            invitation_id=uuid.uuid4(), group_id=group_id, inviter_account_id=inviter_account_id, channel=channel,
            status="PENDING", contact_reference=reference, address=address, address_hint=masked(channel, address),
            create_time=now, expire_time=now + lifetime)
        session.add(invitation)
        await session.flush()
    except DBAPIError as error:
        # Its text can contain the address, and the platform logs what it does not expect.
        log.error("an invitation to an address could not be stored (%s)", type(error.orig).__name__)
        raise Unavailable("The invitation could not be stored") from None
    return invitation


#: Deletes the address and its reference with the invitation's validity.
WITHDRAWN = {"status": "REVOKED", "contact_reference": None, "address": None}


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


def by_token(token: str) -> ColumnElement[bool]:
    return Invitation.token_hash == hash_token(token)


def addressed_to(references: Sequence[bytes]) -> ColumnElement[bool]:
    """Open invitations to one of these verified contacts."""
    return and_(Invitation.status == "PENDING", Invitation.contact_reference.in_(references),
                Invitation.expire_time > func.clock_timestamp())


def by_id(invitation_id: str, account_id: str, references: Sequence[bytes]) -> ColumnElement[bool]:
    """An invitation to an address, for the person it is meant for or who already answered it."""
    key = parse_id(invitation_id)
    if key is None:
        return false()
    return and_(Invitation.invitation_id == key, Invitation.channel != "LINK",
                or_(Invitation.responder_account_id == account_id, addressed_to(references)))


async def find(session: AsyncSession, credential: ColumnElement[bool], *, lock: bool = False) -> Found:
    # clock_timestamp: a transaction that waited for a lock must not accept a token that expired meanwhile.
    query = select(Invitation, Invitation.expire_time <= func.clock_timestamp()).where(credential)
    row = (await session.execute(query.with_for_update() if lock else query)).one_or_none()
    if row is None:
        raise invalid()
    return Found(row[0], row[1])


def withdraw(invitation: Invitation) -> None:
    for name, value in WITHDRAWN.items():
        setattr(invitation, name, value)


def answer(invitation: Invitation, account_id: str, status: str) -> None:
    invitation.status, invitation.responder_account_id = status, account_id
    invitation.respond_time = func.clock_timestamp()
    invitation.contact_reference = invitation.address = None
