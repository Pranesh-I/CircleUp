"""SQLAlchemy models owned by group-svc. Migrations are generated from this metadata."""
from __future__ import annotations

import datetime as dt
import uuid
from typing import TYPE_CHECKING

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Computed,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    LargeBinary,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from circleup_db import service_base
from circleup_events import Messaging

if TYPE_CHECKING:
    class Base(DeclarativeBase):
        pass
else:
    Base = service_base("group_svc")
#: Outbox and inbox. Call ``messaging.publish(session, payload)`` inside a transaction.
messaging = Messaging(Base.metadata)

NAME_LENGTH = 100
DESCRIPTION_LENGTH = 1000
TIMESTAMP = DateTime(timezone=True)


class Group(Base):
    """A group. Its status is derived, so a rule change applies without rewriting rows (see policy.py)."""

    __tablename__ = "groups"

    group_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(Text)
    description: Mapped[str] = mapped_column(Text, server_default="")
    #: Copied from trusted Identity data at creation and never changed.
    region: Mapped[str] = mapped_column(Text)
    organization_id: Mapped[str | None] = mapped_column(Text)
    #: The owner is a membership, so nobody can own a group without being in it.
    owner_membership_id: Mapped[uuid.UUID]
    create_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP, server_default=func.now())
    #: When the group first reached its minimum size. Separates PENDING from RESTRICTED.
    activate_time: Mapped[dt.datetime | None] = mapped_column(TIMESTAMP)
    suspend_time: Mapped[dt.datetime | None] = mapped_column(TIMESTAMP)
    close_time: Mapped[dt.datetime | None] = mapped_column(TIMESTAMP)
    #: Raised by every change to the group or its members.
    version: Mapped[int] = mapped_column(BigInteger, server_default="1")
    #: True while open, NULL once closed. NULL switches the owner constraint off.
    owner_required: Mapped[bool | None] = mapped_column(
        Boolean, Computed("close_time IS NULL OR NULL::boolean", persisted=True))

    __table_args__ = (
        # An open group has exactly one owner, who is a current member of this same group. Checked at
        # commit, because a group and its first membership refer to each other.
        ForeignKeyConstraint(
            ["owner_membership_id", "group_id", "owner_required"],
            ["memberships.membership_id", "memberships.group_id", "memberships.active"],
            name="fk_groups_owner_memberships", deferrable=True, initially="DEFERRED", use_alter=True),
        CheckConstraint(f"char_length(name) BETWEEN 1 AND {NAME_LENGTH}", name="name_length"),
        CheckConstraint(f"char_length(description) <= {DESCRIPTION_LENGTH}", name="description_length"),
        CheckConstraint("region <> ''", name="region_known"),
        CheckConstraint("organization_id <> ''", name="organization_not_empty"),
        CheckConstraint("version > 0", name="version_positive"),
    )


class Membership(Base):
    """One stay in a group. Ended stays are kept: profile access and debts need former members."""

    __tablename__ = "memberships"

    membership_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    group_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("groups.group_id"))
    account_id: Mapped[str] = mapped_column(Text)
    join_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP, server_default=func.now())
    end_time: Mapped[dt.datetime | None] = mapped_column(TIMESTAMP)
    active: Mapped[bool] = mapped_column(Boolean, Computed("end_time IS NULL", persisted=True))

    __table_args__ = (
        UniqueConstraint("membership_id", "group_id", "active"),  # target of the owner constraint
        CheckConstraint("account_id <> ''", name="account_not_empty"),
        CheckConstraint("end_time >= join_time", name="ends_after_join"),
        Index("uq_memberships_current", "group_id", "account_id", unique=True, postgresql_where=text("end_time IS NULL")),
        Index(None, "account_id", "group_id"),
    )


class Invitation(Base):
    """A single-use invitation. Only the hash of its token is stored."""

    __tablename__ = "invitations"

    invitation_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    group_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("groups.group_id"), index=True)
    inviter_account_id: Mapped[str] = mapped_column(Text)
    #: InvitationChannel and InvitationStatus names without their prefix. Expiry is not a stored status.
    channel: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, server_default="PENDING")
    token_hash: Mapped[bytes] = mapped_column(LargeBinary, unique=True)
    create_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP, server_default=func.now())
    expire_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP)
    #: Who accepted or declined it, and when.
    responder_account_id: Mapped[str | None] = mapped_column(Text)
    respond_time: Mapped[dt.datetime | None] = mapped_column(TIMESTAMP)

    __table_args__ = (
        CheckConstraint("channel IN ('LINK')", name="channel_known"),
        CheckConstraint("status IN ('PENDING', 'ACCEPTED', 'DECLINED', 'REVOKED')", name="status_known"),
        CheckConstraint("octet_length(token_hash) = 32", name="token_is_sha256"),
        CheckConstraint("expire_time > create_time", name="expires_after_creation"),
        CheckConstraint("(status IN ('ACCEPTED', 'DECLINED')) = (responder_account_id IS NOT NULL)"
                        " AND (responder_account_id IS NULL) = (respond_time IS NULL)", name="response_complete"),
    )
