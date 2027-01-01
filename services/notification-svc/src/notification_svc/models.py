"""SQLAlchemy models owned by notification-svc. Migrations are generated from this metadata."""
from __future__ import annotations

import datetime as dt
import enum
import uuid
from typing import TYPE_CHECKING

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Index, Integer, Text, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from circleup_db import service_base
from circleup_events import Jobs, Messaging

if TYPE_CHECKING:
    class Base(DeclarativeBase):
        pass
else:
    Base = service_base("notification_svc")
#: Outbox and inbox. Call ``messaging.publish(session, payload)`` inside a transaction.
messaging = Messaging(Base.metadata)
#: Timed jobs. Call ``jobs.schedule(session, ...)`` inside a transaction.
jobs = Jobs(Base.metadata)

TIMESTAMP = DateTime(timezone=True)


class NotificationState(enum.StrEnum):
    #: Stored, but nobody has seen it yet.
    ACCEPTED = "ACCEPTED"
    #: In the account's in-app list. Push, email and SMS have their own ``Delivery``.
    DELIVERED = "DELIVERED"
    #: The account may not see the group at the moment of delivery.
    SKIPPED = "SKIPPED"
    EXPIRED = "EXPIRED"


class Channel(enum.StrEnum):
    PUSH = "PUSH"
    EMAIL = "EMAIL"
    SMS = "SMS"


class DeliveryState(enum.StrEnum):
    #: Waiting for its first or next attempt.
    PENDING = "PENDING"
    #: The provider accepted it. That is not proof that somebody read it.
    SENT = "SENT"
    FAILED = "FAILED"
    #: No longer wanted: the person left the group, changed their preferences or has no such address or device.
    SKIPPED = "SKIPPED"
    EXPIRED = "EXPIRED"


def _one_of(column: str, values: type[enum.StrEnum]) -> str:
    return f"{column} IN ({', '.join(repr(v.value) for v in values)})"


class Notification(Base):
    """One notification for one account. Kept after it ended, so that a repeated request is recognized."""

    __tablename__ = "notification"

    notification_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    #: Unique per business event; the same for all its recipients.
    deduplication_id: Mapped[str] = mapped_column(Text)
    account_id: Mapped[str] = mapped_column(Text)
    #: A NotificationKind name without its prefix.
    kind: Mapped[str] = mapped_column(Text)
    #: Identifiers for navigation. Never text for people, addresses, amounts or tokens.
    data: Mapped[dict[str, str]] = mapped_column(JSONB)
    #: Names and words for the push message (texts.PREVIEWS). Personal data: never logged or listed, and erased when the
    #: last push message has ended.
    preview: Mapped[dict[str, str] | None] = mapped_column(JSONB(none_as_null=True))
    #: If set, only a member of this group receives it.
    group_id: Mapped[uuid.UUID | None]
    state: Mapped[str] = mapped_column(Text, server_default=NotificationState.ACCEPTED.value)
    create_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP, server_default=func.now())
    expire_time: Mapped[dt.datetime | None] = mapped_column(TIMESTAMP)
    deliver_time: Mapped[dt.datetime | None] = mapped_column(TIMESTAMP)
    read: Mapped[bool] = mapped_column(Boolean, server_default="false")

    __table_args__ = (
        UniqueConstraint("deduplication_id", "account_id"),
        CheckConstraint("deduplication_id <> '' AND account_id <> '' AND kind <> ''", name="names_not_empty"),
        CheckConstraint(_one_of("state", NotificationState), name="state_known"),
        CheckConstraint("(state = 'DELIVERED') = (deliver_time IS NOT NULL)", name="delivered_has_time"),
        # A page of somebody's list, newest first; read backwards. Also what a live stream asks for.
        Index(None, "account_id", "deliver_time", "notification_id"),
    )


class DirectMessage(Base):
    """An email or SMS to an address that may have no account. The address and data go as soon as it has ended."""

    __tablename__ = "direct_message"

    message_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    deduplication_id: Mapped[str] = mapped_column(Text, unique=True)
    kind: Mapped[str] = mapped_column(Text)
    channel: Mapped[str] = mapped_column(Text)
    address: Mapped[str | None] = mapped_column(Text)
    #: Can hold a code or an invitation token.
    data: Mapped[dict[str, str] | None] = mapped_column(JSONB(none_as_null=True))
    create_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP, server_default=func.now())
    expire_time: Mapped[dt.datetime | None] = mapped_column(TIMESTAMP)

    __table_args__ = (
        CheckConstraint("deduplication_id <> '' AND kind <> ''", name="names_not_empty"),
        CheckConstraint("channel IN ('EMAIL', 'SMS')", name="channel_known"),
        CheckConstraint("(address IS NULL) = (data IS NULL)", name="erased_together"),
    )


class Delivery(Base):
    """One notification or direct message on one channel to one target, with its attempts."""

    __tablename__ = "delivery"

    delivery_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    notification_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("notification.notification_id"))
    message_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("direct_message.message_id"))
    channel: Mapped[str] = mapped_column(Text)
    #: Only for push. Not a foreign key: the device may be gone before the delivery is.
    device_id: Mapped[uuid.UUID | None]
    state: Mapped[str] = mapped_column(Text, server_default=DeliveryState.PENDING.value)
    attempts: Mapped[int] = mapped_column(Integer, server_default="0")
    #: Why the last attempt failed or none was made: a category such as TIMEOUT, never the provider's text.
    error: Mapped[str | None] = mapped_column(Text)
    #: The provider's own reference, to follow the message there.
    provider_reference: Mapped[str | None] = mapped_column(Text)
    create_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP, server_default=func.now())
    attempt_time: Mapped[dt.datetime | None] = mapped_column(TIMESTAMP)
    end_time: Mapped[dt.datetime | None] = mapped_column(TIMESTAMP)

    __table_args__ = (
        CheckConstraint("num_nonnulls(notification_id, message_id) = 1", name="one_cause"),
        CheckConstraint(_one_of("channel", Channel), name="channel_known"),
        CheckConstraint("(channel = 'PUSH') = (device_id IS NOT NULL)", name="push_has_device"),
        CheckConstraint(_one_of("state", DeliveryState), name="state_known"),
        CheckConstraint("(state = 'PENDING') = (end_time IS NULL)", name="ended_has_time"),
        CheckConstraint("attempts >= 0", name="attempts_not_negative"),
        # Both causes are in it: NULLs are equal here, so without message_id all direct messages would be the same one.
        UniqueConstraint("notification_id", "message_id", "channel", "device_id", postgresql_nulls_not_distinct=True,
                         name="uq_delivery_target"),
        Index(None, "message_id"),
    )


class Device(Base):
    """An app installation that receives push messages for the account that signed in last."""

    __tablename__ = "device"

    device_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    account_id: Mapped[str] = mapped_column(Text)
    #: ANDROID, IOS or WEB.
    platform: Mapped[str] = mapped_column(Text)
    #: Whoever has it can send to the device. Never log it.
    push_token: Mapped[str] = mapped_column(Text, unique=True)
    create_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP, server_default=func.now())
    seen_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP, server_default=func.now())

    __table_args__ = (
        CheckConstraint("account_id <> '' AND push_token <> ''", name="names_not_empty"),
        CheckConstraint("platform IN ('ANDROID', 'IOS', 'WEB')", name="platform_known"),
        Index(None, "account_id"),
    )


class Preferences(Base):
    """What an account chose. Without a row the defaults apply, which are the same as the column defaults here."""

    __tablename__ = "preferences"

    account_id: Mapped[str] = mapped_column(Text, primary_key=True)
    # Decided by Pranesh on 24 December 2026: only push is on until somebody chooses otherwise.
    push_enabled: Mapped[bool] = mapped_column(Boolean, server_default="true")
    email_enabled: Mapped[bool] = mapped_column(Boolean, server_default="false")
    sms_enabled: Mapped[bool] = mapped_column(Boolean, server_default="false")
    #: Shown in the app only.
    muted_kinds: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default="{}")
    #: Push messages then show no names and no words. Decided by Pranesh on 29 December 2026: off until somebody chooses it.
    hide_previews: Mapped[bool] = mapped_column(Boolean, server_default="false")
    #: Nothing of these groups reaches a phone or mailbox, and their calls do not ring.
    muted_group_ids: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default="{}")

    __table_args__ = (CheckConstraint("account_id <> ''", name="account_not_empty"),)
