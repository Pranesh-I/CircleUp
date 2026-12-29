"""SQLAlchemy models owned by location-svc. Migrations are generated from this metadata."""
from __future__ import annotations

import datetime as dt
import uuid
from typing import TYPE_CHECKING

from sqlalchemy import BigInteger, CheckConstraint, DateTime, Double, ForeignKey, Index, Text, func, text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from circleup_db import service_base
from circleup_events import Messaging

if TYPE_CHECKING:
    class Base(DeclarativeBase):
        pass
else:
    Base = service_base("location_svc")

#: Outbox and inbox. Call ``messaging.publish(session, payload)`` inside a transaction.
messaging = Messaging(Base.metadata)

ACTIVE, STOPPED, EXPIRED, REVOKED = "ACTIVE", "STOPPED", "EXPIRED", "REVOKED"
Time = DateTime(timezone=True)
#: PostgreSQL keeps old row versions until a vacuum. By default a small table may wait for hours.
VACUUM_SOON = {"autovacuum_vacuum_scale_factor": 0, "autovacuum_vacuum_threshold": 0}
_PLACE = "latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180 AND accuracy_meters >= 0"


class SharingSession(Base):
    """One consent to share for a limited time. It holds no coordinates."""

    __tablename__ = "sharing_session"
    __table_args__ = (
        CheckConstraint(f"status IN ('{ACTIVE}', '{STOPPED}', '{EXPIRED}', '{REVOKED}')", name="status"),
        CheckConstraint(f"(status = '{ACTIVE}') = (end_time IS NULL)", name="end_time"),
        CheckConstraint("expire_time > start_time AND expire_time <= start_time + interval '4 hours'", name="duration"),
        Index("uq_sharing_session_active", "group_id", "account_id", unique=True, postgresql_where=text("end_time IS NULL")),
        Index("ix_sharing_session_open_account_id", "account_id", postgresql_where=text("end_time IS NULL")),
    )

    session_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    group_id: Mapped[uuid.UUID]
    account_id: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, server_default=ACTIVE)
    #: When the member agreed to this session. A new session needs a new consent.
    consent_time: Mapped[dt.datetime] = mapped_column(Time)
    start_time: Mapped[dt.datetime] = mapped_column(Time)
    expire_time: Mapped[dt.datetime] = mapped_column(Time)
    #: Three seconds after the start of the last check with Group that allowed sharing.
    lease_until: Mapped[dt.datetime] = mapped_column(Time)
    end_time: Mapped[dt.datetime | None] = mapped_column(Time)


class LatestPosition(Base):
    """The one position kept per session. It is replaced by a newer one and deleted when the session ends."""

    __tablename__ = "latest_position"
    __table_args__ = (CheckConstraint(_PLACE, name="place"), CheckConstraint("sequence > 0", name="sequence"),
                      {"postgresql_with": VACUUM_SOON})

    session_id: Mapped[uuid.UUID] = mapped_column(ForeignKey(SharingSession.session_id, ondelete="CASCADE"), primary_key=True)
    sequence: Mapped[int] = mapped_column(BigInteger)
    latitude: Mapped[float] = mapped_column(Double)
    longitude: Mapped[float] = mapped_column(Double)
    accuracy_meters: Mapped[float] = mapped_column(Double)
    capture_time: Mapped[dt.datetime] = mapped_column(Time)
    store_time: Mapped[dt.datetime] = mapped_column(Time, server_default=func.now())


class LocationPin(Base):
    """A single place that its creator chose to show the group for at most 24 hours."""

    __tablename__ = "location_pin"
    __table_args__ = (CheckConstraint(_PLACE, name="place"),
                      CheckConstraint("char_length(label) <= 100", name="label"),
                      CheckConstraint("expire_time > create_time AND expire_time <= create_time + interval '24 hours'",
                                      name="lifetime"),
                      Index(None, "group_id"), Index(None, "expire_time"),
                      {"postgresql_with": VACUUM_SOON})

    pin_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    group_id: Mapped[uuid.UUID]
    account_id: Mapped[str] = mapped_column(Text)
    latitude: Mapped[float] = mapped_column(Double)
    longitude: Mapped[float] = mapped_column(Double)
    accuracy_meters: Mapped[float] = mapped_column(Double)
    capture_time: Mapped[dt.datetime] = mapped_column(Time)
    label: Mapped[str] = mapped_column(Text)
    create_time: Mapped[dt.datetime] = mapped_column(Time)
    expire_time: Mapped[dt.datetime] = mapped_column(Time)
