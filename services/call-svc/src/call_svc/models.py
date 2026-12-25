"""SQLAlchemy models owned by call-svc. Migrations are generated from this metadata."""
from __future__ import annotations

import datetime as dt
import uuid
from typing import TYPE_CHECKING

from sqlalchemy import BigInteger, CheckConstraint, DateTime, ForeignKey, Index, SmallInteger, Text, func, text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from circleup_db import service_base
from circleup_events import Jobs, Messaging

if TYPE_CHECKING:
    class Base(DeclarativeBase):
        pass
else:
    Base = service_base("call_svc")

#: Outbox and inbox. Call ``messaging.publish(session, payload)`` inside a transaction.
messaging = Messaging(Base.metadata)
#: Requests to Notification that must not get lost.
jobs = Jobs(Base.metadata)

#: The approved limits (OPEN-05). A rule may only lower them.
MAX_SEATS = 8
MAX_SECONDS = 3600

RINGING, ACTIVE, ENDED = "RINGING", "ACTIVE", "ENDED"
JOINED, DECLINED, LEFT, REMOVED = "JOINED", "DECLINED", "LEFT", "REMOVED"
Time = DateTime(timezone=True)
OPEN = text("end_time IS NULL")


class Call(Base):
    """One call of a group. A group has at most one open call."""

    __tablename__ = "call"
    __table_args__ = (
        CheckConstraint("kind IN ('AUDIO', 'VIDEO')", name="kind"),
        CheckConstraint(f"status IN ('{RINGING}', '{ACTIVE}', '{ENDED}')", name="status"),
        CheckConstraint(f"(status = '{ENDED}') = (end_time IS NOT NULL)", name="end_time"),
        CheckConstraint(f"maximum_participants BETWEEN 1 AND {MAX_SEATS}", name="maximum_participants"),
        CheckConstraint(f"end_deadline > start_time AND end_deadline <= start_time + interval '{MAX_SECONDS} seconds'",
                        name="duration"),
        Index("uq_call_open_group_id", "group_id", unique=True, postgresql_where=OPEN),
        Index("ix_call_group_id_start_time", "group_id", "start_time", "call_id"),
        Index("ix_call_room_open", "call_id", postgresql_where=text("room_open")),
    )

    call_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    group_id: Mapped[uuid.UUID]
    initiator_account_id: Mapped[str] = mapped_column(Text)
    kind: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, server_default=RINGING)
    #: Set if an event started the call. Everybody then joins with microphone and camera off.
    event_id: Mapped[str | None] = mapped_column(Text)
    maximum_participants: Mapped[int] = mapped_column(SmallInteger)
    #: The rules that the two limits come from. An older answer never replaces a newer one.
    rules_revision: Mapped[int] = mapped_column(BigInteger)
    start_time: Mapped[dt.datetime] = mapped_column(Time)
    ring_until: Mapped[dt.datetime] = mapped_column(Time)
    end_deadline: Mapped[dt.datetime] = mapped_column(Time)
    end_time: Mapped[dt.datetime | None] = mapped_column(Time)
    end_reason: Mapped[str | None] = mapped_column(Text)
    #: A room may exist in LiveKit. Cleared only after LiveKit confirmed that it is closed.
    room_open: Mapped[bool] = mapped_column(server_default=text("false"))


class CallTrigger(Base):
    """Which call an event's trigger led to, so that a repeated request returns the same one."""

    __tablename__ = "call_trigger"

    group_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    event_id: Mapped[str] = mapped_column(Text, primary_key=True)
    trigger_id: Mapped[str] = mapped_column(Text, primary_key=True)
    call_id: Mapped[uuid.UUID] = mapped_column(ForeignKey(Call.call_id, ondelete="CASCADE"))


class CallParticipant(Base):
    """What members see about a person in a call. Whether they may be in the room is decided by their seat."""

    __tablename__ = "call_participant"
    __table_args__ = (
        CheckConstraint(f"status IN ('{RINGING}', '{JOINED}', '{DECLINED}', '{LEFT}', '{REMOVED}')", name="status"),)

    call_id: Mapped[uuid.UUID] = mapped_column(ForeignKey(Call.call_id, ondelete="CASCADE"), primary_key=True)
    account_id: Mapped[str] = mapped_column(Text, primary_key=True)
    status: Mapped[str] = mapped_column(Text)
    audio_muted: Mapped[bool] = mapped_column(server_default=text("true"))
    video_muted: Mapped[bool] = mapped_column(server_default=text("true"))
    join_time: Mapped[dt.datetime | None] = mapped_column(Time)


class CallSeat(Base):
    """One admission of one person. Coming back later takes a new seat with a new identity in LiveKit.

    A seat stays taken until LiveKit confirmed that its holder is out (``cut_time``), so the unique seat number
    keeps the room at eight people whatever the code does.
    """

    __tablename__ = "call_seat"
    __table_args__ = (
        CheckConstraint(f"number BETWEEN 1 AND {MAX_SEATS}", name="number"),
        CheckConstraint("cut_time IS NULL OR end_time IS NOT NULL", name="cut_time"),
        Index("uq_call_seat_number", "call_id", "number", unique=True, postgresql_where=text("cut_time IS NULL")),
        Index("uq_call_seat_open_account_id", "call_id", "account_id", unique=True, postgresql_where=OPEN),
        Index("ix_call_seat_uncut", "seat_id", postgresql_where=text("cut_time IS NULL")),
    )

    seat_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    call_id: Mapped[uuid.UUID] = mapped_column(ForeignKey(Call.call_id, ondelete="CASCADE"))
    account_id: Mapped[str] = mapped_column(Text)
    number: Mapped[int] = mapped_column(SmallInteger)
    reserve_time: Mapped[dt.datetime] = mapped_column(Time)
    #: A reserved seat that nobody uses by then is free again.
    connect_deadline: Mapped[dt.datetime] = mapped_column(Time)
    connect_time: Mapped[dt.datetime | None] = mapped_column(Time)
    #: Since when LiveKit no longer lists the holder.
    absent_since: Mapped[dt.datetime | None] = mapped_column(Time)
    #: Three seconds after the start of the last check with Group that allowed the call.
    lease_until: Mapped[dt.datetime] = mapped_column(Time)
    end_time: Mapped[dt.datetime | None] = mapped_column(Time)
    end_reason: Mapped[str | None] = mapped_column(Text)
    cut_time: Mapped[dt.datetime | None] = mapped_column(Time)


class ProviderEvent(Base):
    """LiveKit's webhooks that were already applied."""

    __tablename__ = "provider_event"
    __table_args__ = (Index(None, "receive_time"),)

    event_id: Mapped[str] = mapped_column(Text, primary_key=True)
    receive_time: Mapped[dt.datetime] = mapped_column(Time, server_default=func.now())
