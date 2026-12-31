"""SQLAlchemy models owned by group-svc. Migrations are generated from this metadata."""
from __future__ import annotations

import datetime as dt
import uuid
from typing import TYPE_CHECKING

from sqlalchemy import (
    ARRAY,
    BigInteger,
    Boolean,
    CheckConstraint,
    Computed,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Identity,
    Index,
    LargeBinary,
    SmallInteger,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from circleup_db import service_base
from circleup_events import Jobs, Messaging

if TYPE_CHECKING:
    class Base(DeclarativeBase):
        pass
else:
    Base = service_base("group_svc")
#: Outbox and inbox. Call ``messaging.publish(session, payload)`` inside a transaction.
messaging = Messaging(Base.metadata)
#: Requests to other services, stored with the change that causes them (see outbound.py).
jobs = Jobs(Base.metadata)

NAME_LENGTH = 100
MESSAGE_LENGTH = 2000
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
    #: Number of GroupColour. NULL until the owner chooses one: then it follows from the ID (see policy.py).
    colour: Mapped[int | None] = mapped_column(SmallInteger)
    #: Photos of the album in Media. Nothing here knows whether they still exist.
    picture_photo_id: Mapped[uuid.UUID | None]
    banner_photo_id: Mapped[uuid.UUID | None]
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
        CheckConstraint("colour BETWEEN 1 AND 9", name="colour_known"),
        CheckConstraint("organization_id <> ''", name="organization_not_empty"),
        CheckConstraint("version > 0", name="version_positive"),
        Index(None, "create_time", "group_id"),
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
    """A single-use invitation. A link has a token, of which only the hash is stored.

    One sent to an address has no token. It belongs to whoever has verified that address, which Identity's
    ``contact_reference`` tells without revealing the address (docs/identity.md, "Contact references").
    """

    __tablename__ = "invitations"

    invitation_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    group_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("groups.group_id"), index=True)
    inviter_account_id: Mapped[str] = mapped_column(Text)
    #: InvitationChannel and InvitationStatus names without their prefix. Expiry is not a stored status.
    channel: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, server_default="PENDING")
    token_hash: Mapped[bytes | None] = mapped_column(LargeBinary, unique=True)
    contact_reference: Mapped[bytes | None] = mapped_column(LargeBinary)
    #: Personal data. Only until Notification has accepted the message, never logged or returned.
    address: Mapped[str | None] = mapped_column(Text)
    #: Masked, for example a***@example.com.
    address_hint: Mapped[str | None] = mapped_column(Text)
    create_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP, server_default=func.now())
    expire_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP)
    #: Who accepted or declined it, and when.
    responder_account_id: Mapped[str | None] = mapped_column(Text)
    respond_time: Mapped[dt.datetime | None] = mapped_column(TIMESTAMP)

    __table_args__ = (
        CheckConstraint("channel IN ('LINK', 'EMAIL', 'PHONE')", name="channel_known"),
        CheckConstraint("(channel = 'LINK') = (token_hash IS NOT NULL) AND (channel = 'LINK') = (address_hint IS NULL)",
                        name="credential_matches_channel"),
        # Whatever ends an invitation also deletes what could identify the invited person.
        CheckConstraint("(status = 'PENDING' AND channel <> 'LINK') OR (contact_reference IS NULL AND address IS NULL)",
                        name="contact_only_while_pending"),
        CheckConstraint("octet_length(contact_reference) = 32", name="reference_length"),
        # At most one open invitation per address and group.
        UniqueConstraint("group_id", "contact_reference"),
        CheckConstraint("status IN ('PENDING', 'ACCEPTED', 'DECLINED', 'REVOKED')", name="status_known"),
        CheckConstraint("octet_length(token_hash) = 32", name="token_is_sha256"),
        CheckConstraint("expire_time > create_time", name="expires_after_creation"),
        CheckConstraint("(status IN ('ACCEPTED', 'DECLINED')) = (responder_account_id IS NOT NULL)"
                        " AND (responder_account_id IS NULL) = (respond_time IS NULL)", name="response_complete"),
    )


class InvitationAttempt(Base):
    """One request to invite an address. Counted before Identity is asked, so it also limits guessing."""

    __tablename__ = "invitation_attempts"

    attempt_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    account_id: Mapped[str] = mapped_column(Text)
    group_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("groups.group_id"))
    create_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP, server_default=func.now())

    __table_args__ = (Index(None, "account_id", "create_time"), Index(None, "group_id", "create_time"))


class ChatMessage(Base):
    """A message to the group. Deleting one erases its text and keeps the row, so that open apps learn about it."""

    __tablename__ = "chat_messages"

    message_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    group_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("groups.group_id"))
    account_id: Mapped[str] = mapped_column(Text)
    #: Personal data, never logged. NULL once deleted.
    text: Mapped[str | None] = mapped_column(Text)
    #: The value of ``change`` when it was sent. Both come from one sequence per group, taken under the group's lock.
    sequence: Mapped[int] = mapped_column(BigInteger)
    change: Mapped[int] = mapped_column(BigInteger)
    #: The Idempotency-Key. Kept here, because a stored response would keep the text of a deleted message.
    send_key: Mapped[str] = mapped_column(Text)
    create_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP, server_default=func.now())
    #: The answered message, of the same group. Never its words: they are gone when it is deleted.
    reply_to: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("chat_messages.message_id"))
    #: Of the group's album. Media decides who may load it. NULL once deleted.
    photo_id: Mapped[uuid.UUID | None]
    edit_time: Mapped[dt.datetime | None] = mapped_column(TIMESTAMP)

    __table_args__ = (
        CheckConstraint(f"char_length(text) <= {MESSAGE_LENGTH} AND (text <> '' OR photo_id IS NOT NULL)", name="text_length"),
        CheckConstraint("sequence > 0 AND change >= sequence", name="change_follows_sequence"),
        UniqueConstraint("group_id", "sequence"),
        UniqueConstraint("group_id", "change"),
        UniqueConstraint("group_id", "account_id", "send_key"),
        Index(None, "account_id", "create_time"),
    )


class ChatReaction(Base):
    """One person's reaction to one message. ``kind`` is a ChatReactionKind without its prefix."""

    __tablename__ = "chat_reactions"

    message_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("chat_messages.message_id"), primary_key=True)
    account_id: Mapped[str] = mapped_column(Text, primary_key=True)
    kind: Mapped[str] = mapped_column(Text)
    create_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP, server_default=func.now())

    __table_args__ = (
        CheckConstraint("kind IN ('THUMBS_UP', 'HEART', 'LAUGH', 'SURPRISED', 'SAD', 'THANKS')", name="kind_known"),
        Index(None, "account_id"),
    )


class ChatRead(Base):
    """How far somebody has seen a conversation. No history is kept."""

    __tablename__ = "chat_reads"

    group_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("groups.group_id"), primary_key=True)
    account_id: Mapped[str] = mapped_column(Text, primary_key=True)
    read_sequence: Mapped[int] = mapped_column(BigInteger, server_default="0")
    #: Not used since CU-254: every message is announced. Kept for the version from before.
    notified_sequence: Mapped[int] = mapped_column(BigInteger, server_default="0")

    __table_args__ = (
        CheckConstraint("read_sequence >= 0 AND notified_sequence >= 0", name="not_negative"),
        Index(None, "account_id"),
    )


class Block(Base):
    """``account_id`` does not want to hear from ``blocked_account_id``. See blocks.py."""

    __tablename__ = "blocks"

    account_id: Mapped[str] = mapped_column(Text, primary_key=True)
    blocked_account_id: Mapped[str] = mapped_column(Text, primary_key=True)
    create_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP, server_default=func.now())

    __table_args__ = (
        CheckConstraint("account_id <> '' AND blocked_account_id <> '' AND account_id <> blocked_account_id", name="two_people"),
        Index(None, "blocked_account_id"),
    )


class Presence(Base):
    """When somebody's app was last open. One row per account, overwritten: no history is kept."""

    __tablename__ = "presence"

    account_id: Mapped[str] = mapped_column(Text, primary_key=True)
    last_seen_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP, server_default=func.now())


_SCOPES = "scope IN ('GLOBAL', 'REGION', 'ORGANIZATION')"
_SCOPE_ID = "(scope = 'GLOBAL') = (scope_id = '')"


class RuleRevision(Base):
    """One published set of rules for one scope. A trigger refuses to change or delete it.

    The rule columns have the names of the ``RuleSet`` fields. An empty one inherits the wider scope.
    """

    __tablename__ = "rule_revisions"
    __table_args__ = (
        CheckConstraint(_SCOPES, name="scope"),
        CheckConstraint(_SCOPE_ID, name="scope_id"),
        CheckConstraint("registration_minimum_age >= 18 AND join_minimum_age >= 18", name="minimum_age"),
        CheckConstraint("registration_maximum_age >= registration_minimum_age AND join_maximum_age >= join_minimum_age "
                        "AND group_maximum_size >= group_minimum_size", name="ranges"),
        CheckConstraint("group_minimum_size >= 2 AND maximum_image_bytes > 0 AND group_storage_bytes > 0 "
                        "AND maximum_call_participants >= 2 AND maximum_call_duration_seconds > 0", name="limits"),
        # An inner scope may leave any rule out. The global one is the base and must be complete.
        CheckConstraint(
            "scope <> 'GLOBAL' OR (num_nulls(registration_minimum_age, join_minimum_age, group_minimum_size, group_maximum_size, "
            "location_enabled, images_enabled, expenses_enabled, calls_enabled, events_enabled, maximum_image_bytes, "
            "group_storage_bytes, maximum_call_participants, maximum_call_duration_seconds) = 0 "
            "AND cardinality(accepted_image_types) > 0)", name="global_is_complete"),
        CheckConstraint("accepted_image_types <@ ARRAY['JPEG', 'PNG', 'WEBP']", name="image_types"),
        # Lets active_rules prove that a pointer stays inside its own scope.
        UniqueConstraint("revision_id", "scope", "scope_id"),
    )
    revision_id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    #: One increasing sequence for all scopes.
    revision: Mapped[int] = mapped_column(BigInteger, Identity(always=True), unique=True)
    scope: Mapped[str] = mapped_column(Text)
    #: Region code or organization ID. Empty for GLOBAL.
    scope_id: Mapped[str] = mapped_column(Text, server_default="")
    reason: Mapped[str] = mapped_column(Text)
    #: Empty for the rules that came with the installation.
    author_account_id: Mapped[uuid.UUID | None]
    create_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP, server_default=func.now())

    registration_minimum_age: Mapped[int | None]
    registration_maximum_age: Mapped[int | None]
    join_minimum_age: Mapped[int | None]
    join_maximum_age: Mapped[int | None]
    group_minimum_size: Mapped[int | None]
    group_maximum_size: Mapped[int | None]
    location_enabled: Mapped[bool | None]
    images_enabled: Mapped[bool | None]
    expenses_enabled: Mapped[bool | None]
    calls_enabled: Mapped[bool | None]
    events_enabled: Mapped[bool | None]
    accepted_image_types: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default="{}")
    maximum_image_bytes: Mapped[int | None] = mapped_column(BigInteger)
    group_storage_bytes: Mapped[int | None] = mapped_column(BigInteger)
    maximum_call_participants: Mapped[int | None]
    maximum_call_duration_seconds: Mapped[int | None]


class AuditEntry(Base):
    """One privileged action, here or in another service. A trigger refuses to change or delete it."""

    __tablename__ = "audit_entries"

    #: For an action in another service, the ID of its event, so that it is stored once.
    entry_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    #: An AuditOperation name without its prefix.
    operation: Mapped[str] = mapped_column(Text)
    actor_account_id: Mapped[str] = mapped_column(Text)
    target_id: Mapped[str] = mapped_column(Text)
    reason: Mapped[str] = mapped_column(Text, server_default="")
    #: When the action happened.
    create_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP, server_default=func.now())
    producer: Mapped[str] = mapped_column(Text)
    report_id: Mapped[str] = mapped_column(Text, server_default="")
    group_id: Mapped[str] = mapped_column(Text, server_default="")
    #: Whose administrators may read it. Platform administrators always may.
    organization_ids: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default="{}")

    __table_args__ = (
        CheckConstraint("operation <> '' AND actor_account_id <> '' AND target_id <> ''", name="complete"),
        Index(None, "create_time", "entry_id"),
        Index(None, "target_id"),
        Index(None, "organization_ids", postgresql_using="gin"),
    )


class Report(Base):
    """A member's report about an account, group, photo or event. A trigger refuses to reopen or change a closed one."""

    __tablename__ = "reports"

    report_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    #: ReportSubject, ReportCategory and ReportStatus names without their prefix.
    subject: Mapped[str] = mapped_column(Text)
    subject_id: Mapped[str] = mapped_column(Text)
    group_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("groups.group_id"))
    reporter_account_id: Mapped[str] = mapped_column(Text)
    category: Mapped[str] = mapped_column(Text)
    details: Mapped[str] = mapped_column(Text, server_default="")
    status: Mapped[str] = mapped_column(Text, server_default="OPEN")
    create_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP, server_default=func.now())
    reviewer_account_id: Mapped[str | None] = mapped_column(Text)
    review_time: Mapped[dt.datetime | None] = mapped_column(TIMESTAMP)
    resolver_account_id: Mapped[str | None] = mapped_column(Text)
    resolve_time: Mapped[dt.datetime | None] = mapped_column(TIMESTAMP)
    resolution: Mapped[str] = mapped_column(Text, server_default="")

    __table_args__ = (
        CheckConstraint("subject IN ('ACCOUNT', 'GROUP', 'PHOTO', 'EVENT') AND subject_id <> ''", name="subject_known"),
        CheckConstraint("category IN ('HARASSMENT', 'INAPPROPRIATE_CONTENT', 'SPAM', 'SAFETY', 'OTHER')", name="category_known"),
        CheckConstraint("status IN ('OPEN', 'REVIEWING', 'RESOLVED', 'DISMISSED')", name="status_known"),
        CheckConstraint("status <> 'REVIEWING' OR (reviewer_account_id IS NOT NULL AND review_time IS NOT NULL)",
                        name="review_complete"),
        CheckConstraint("(status IN ('RESOLVED', 'DISMISSED')) = (resolve_time IS NOT NULL)"
                        " AND (resolve_time IS NULL) = (resolver_account_id IS NULL)"
                        " AND (resolve_time IS NULL) = (resolution = '')", name="resolution_complete"),
        # One open report per person and subject. Reporting again returns it.
        Index("uq_reports_open", "reporter_account_id", "group_id", "subject", "subject_id", unique=True,
              postgresql_where=text("resolve_time IS NULL")),
        Index(None, "create_time", "report_id"),
        Index(None, "group_id"),
    )


class ActiveRules(Base):
    """Which revision of a scope applies now. A scope without a row adds no rules."""

    __tablename__ = "active_rules"
    __table_args__ = (
        CheckConstraint(_SCOPES, name="scope"),
        CheckConstraint("region IS NULL OR scope = 'ORGANIZATION'", name="region_of_organization"),
        ForeignKeyConstraint(["revision_id", "scope", "scope_id"],
                             [f"group_svc.rule_revisions.{c}" for c in ("revision_id", "scope", "scope_id")]),
    )
    scope: Mapped[str] = mapped_column(Text, primary_key=True)
    scope_id: Mapped[str] = mapped_column(Text, primary_key=True, server_default="")
    revision_id: Mapped[uuid.UUID]
    #: Only for an organization: its region, whose rules apply together with its own.
    region: Mapped[str | None] = mapped_column(Text)
