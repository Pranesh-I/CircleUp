"""SQLAlchemy models owned by identity-svc. Migrations are generated from this metadata."""
from __future__ import annotations

import datetime as dt
import uuid
from typing import Any

from sqlalchemy import CheckConstraint, Date, DateTime, ForeignKey, Index, Text, UniqueConstraint, func, text
from sqlalchemy.orm import Mapped, mapped_column

from circleup_db import service_base
from circleup_events import Jobs, Messaging

Base: Any = service_base("identity_svc")
#: Outbox and inbox. Call ``messaging.publish(session, payload)`` inside a transaction.
messaging = Messaging(Base.metadata)
#: Requests to other services, stored with the change that causes them (see revocations.py).
jobs = Jobs(Base.metadata)

_NOW = func.now()


def _one_of(column: str, *values: str) -> CheckConstraint:
    return CheckConstraint(f"{column} IN ({', '.join(repr(v) for v in values)})", name=column)


class Account(Base):
    """One person. ``id`` is the only identifier other services ever see."""

    __tablename__ = "accounts"
    __table_args__ = (
        _one_of("status", "ACTIVE", "SUSPENDED", "DELETED"),
        _one_of("age_assurance", "SELF_DECLARED"),
        # Personal data may be missing only once the account is deleted.
        CheckConstraint("status = 'DELETED' OR (subject IS NOT NULL AND date_of_birth IS NOT NULL)", name="personal_data"),
        Index(None, "create_time", "id"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    #: ``sub`` of the identity provider.
    subject: Mapped[str | None] = mapped_column(Text, unique=True)
    display_name: Mapped[str] = mapped_column(Text)
    avatar_url: Mapped[str] = mapped_column(Text, server_default="")
    #: Never leaves this service.
    date_of_birth: Mapped[dt.date | None] = mapped_column(Date)
    age_assurance: Mapped[str] = mapped_column(Text, server_default="SELF_DECLARED")
    status: Mapped[str] = mapped_column(Text, server_default="ACTIVE")
    platform_admin: Mapped[bool] = mapped_column(server_default=text("false"))
    #: Region of the organization that first invited the account, or the one for people who came without one.
    region: Mapped[str] = mapped_column(Text)
    #: Sign-ins from before this time are refused.
    sessions_valid_after: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    create_time: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), server_default=_NOW)


class Contact(Base):
    """An address of an account. Only a verified one counts, and it belongs to one account."""

    __tablename__ = "contacts"
    __table_args__ = (
        _one_of("kind", "EMAIL", "PHONE"),
        UniqueConstraint("account_id", "kind", "address"),
        Index("uq_contacts_verified_address", "kind", "address", unique=True, postgresql_where=text("verified_time IS NOT NULL")),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    account_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("identity_svc.accounts.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(Text)
    #: Normalized: lower case for email, E.164 for phone.
    address: Mapped[str] = mapped_column(Text)
    verified_time: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    code_hash: Mapped[bytes | None]
    code_send_time: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    code_expire_time: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    code_attempts: Mapped[int] = mapped_column(server_default="0")
    create_time: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), server_default=_NOW)


class Organization(Base):
    __tablename__ = "organizations"
    __table_args__ = (CheckConstraint("region <> ''", name="region"), Index(None, "create_time", "id"))
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(Text)
    #: Fixed at creation: accounts, groups and rules derive their region from it.
    region: Mapped[str] = mapped_column(Text)
    create_time: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), server_default=_NOW)


class Membership(Base):
    """A role that counts in one organization only. Leaving deletes the row."""

    __tablename__ = "organization_members"
    __table_args__ = (_one_of("role", "MEMBER", "ADMIN"),)
    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("identity_svc.organizations.id", ondelete="CASCADE"), primary_key=True)
    account_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("identity_svc.accounts.id", ondelete="CASCADE"), primary_key=True, index=True)
    role: Mapped[str] = mapped_column(Text, server_default="MEMBER")
    join_time: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), server_default=_NOW)


class Invitation(Base):
    """An invitation to one address. The token is stored only as a hash."""

    __tablename__ = "organization_invitations"
    __table_args__ = (
        _one_of("kind", "EMAIL", "PHONE"),
        _one_of("status", "PENDING", "ACCEPTED", "DECLINED", "REVOKED"),
        Index("uq_organization_invitations_pending", "organization_id", "kind", "address", unique=True,
              postgresql_where=text("status = 'PENDING'")),
        Index(None, "kind", "address"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("identity_svc.organizations.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(Text)
    address: Mapped[str] = mapped_column(Text)
    token_hash: Mapped[bytes] = mapped_column(unique=True)
    #: An expired invitation stays PENDING here; ``expire_time`` decides.
    status: Mapped[str] = mapped_column(Text, server_default="PENDING")
    #: Empty when an operator created it on the command line.
    inviter_account_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("identity_svc.accounts.id", ondelete="SET NULL"))
    accepted_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("identity_svc.accounts.id", ondelete="SET NULL"))
    expire_time: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True))
    create_time: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), server_default=_NOW)


class Deletion(Base):
    """An account that its owner deleted (deletion.py). It holds no personal data and is kept as proof."""

    __tablename__ = "deletions"
    __table_args__ = (CheckConstraint("erase_due_time > delete_time", name="due_later"),)
    #: That of the ``AccountDeleted`` event.
    event_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    account_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("identity_svc.accounts.id", ondelete="CASCADE"), unique=True)
    delete_time: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True))
    erase_due_time: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True))
    #: When all services had reported and the sign-in was gone.
    complete_time: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))


class ErasureReport(Base):
    """A service says that it has erased its part of a deletion."""

    __tablename__ = "erasure_reports"
    __table_args__ = (_one_of("outcome", "ERASED", "PSEUDONYMIZED"),)
    event_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("identity_svc.deletions.event_id", ondelete="CASCADE"),
                                                primary_key=True)
    service: Mapped[str] = mapped_column(Text, primary_key=True)
    outcome: Mapped[str] = mapped_column(Text)
    erase_time: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True))
