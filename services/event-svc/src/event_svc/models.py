"""SQLAlchemy models owned by event-svc. Migrations are generated from this metadata."""
from __future__ import annotations

import datetime as dt
import enum
import uuid
from typing import TYPE_CHECKING

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    Double,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from circleup_db import service_base
from circleup_db.idempotency import IdempotencyKeys
from circleup_events import Jobs, Messaging

if TYPE_CHECKING:
    class Base(DeclarativeBase):
        pass
else:
    Base = service_base("event_svc")
#: Outbox and inbox. Call ``messaging.publish(session, payload)`` inside a transaction.
messaging = Messaging(Base.metadata)
#: Reminders, starts and requests to other services. Call ``jobs.schedule(session, ...)`` inside a transaction.
jobs = Jobs(Base.metadata)
#: Results of repeated requests. Call ``idempotency.run(session, ...)`` inside a transaction.
idempotency = IdempotencyKeys(Base.metadata)

TITLE_LENGTH = 200
DESCRIPTION_LENGTH = 4000
PLACE_NAME_LENGTH = 200
ADDRESS_LENGTH = 500
QUESTION_LENGTH = 200
OPTION_LENGTH = 100
MAXIMUM_REMINDERS = 5
#: Four weeks.
MAXIMUM_REMINDER_MINUTES = 40_320
TIMESTAMP = DateTime(timezone=True)


class Status(enum.StrEnum):
    """What was decided. That an event has ended follows from its end time."""

    SCHEDULED = "SCHEDULED"
    STARTED = "STARTED"
    CANCELLED = "CANCELLED"


class Action(enum.StrEnum):
    NOTIFY = "NOTIFY"
    CALL = "CALL"


class Kind(enum.StrEnum):
    AUDIO = "AUDIO"
    VIDEO = "VIDEO"


class Answer(enum.StrEnum):
    YES = "YES"
    NO = "NO"
    MAYBE = "MAYBE"


def _known(column: str, values: type[enum.StrEnum]) -> str:
    return f"{column} IN ({', '.join(repr(v.value) for v in values)})"


class Event(Base):
    """Lock this row before changing the event, its reminders or its start."""

    __tablename__ = "event"

    event_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    group_id: Mapped[uuid.UUID]
    #: NULL after the creator deleted their account.
    creator_account_id: Mapped[str | None] = mapped_column(Text)
    title: Mapped[str] = mapped_column(Text)
    description: Mapped[str] = mapped_column(Text, server_default="")
    place_name: Mapped[str] = mapped_column(Text, server_default="")
    place_address: Mapped[str] = mapped_column(Text, server_default="")
    latitude: Mapped[float | None] = mapped_column(Double)
    longitude: Mapped[float | None] = mapped_column(Double)
    #: The exact moment. Together with ``time_zone`` it gives the local time, also across daylight-saving changes.
    start_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP)
    end_time: Mapped[dt.datetime | None] = mapped_column(TIMESTAMP)
    #: IANA name.
    time_zone: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, server_default=Status.SCHEDULED.value)
    start_action: Mapped[str] = mapped_column(Text)
    #: Set exactly if the start action is CALL.
    call_kind: Mapped[str | None] = mapped_column(Text)
    #: Distinct, the earliest reminder first. Each has a timed job while it is still to come.
    reminder_minutes: Mapped[list[int]] = mapped_column(ARRAY(Integer), server_default=text("'{}'"))
    #: Members when the event was last changed. Only tells whom to ask Group about; never a permission.
    known_account_ids: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default=text("'{}'"))
    version: Mapped[int] = mapped_column(BigInteger, server_default="1")
    create_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP, server_default=func.now())

    __table_args__ = (
        CheckConstraint("creator_account_id <> ''", name="creator_not_empty"),
        CheckConstraint(f"char_length(title) BETWEEN 1 AND {TITLE_LENGTH}", name="title_length"),
        CheckConstraint(f"char_length(description) <= {DESCRIPTION_LENGTH}", name="description_length"),
        CheckConstraint(f"char_length(place_name) <= {PLACE_NAME_LENGTH}", name="place_name_length"),
        CheckConstraint(f"char_length(place_address) <= {ADDRESS_LENGTH}", name="place_address_length"),
        CheckConstraint("(latitude IS NULL) = (longitude IS NULL)", name="coordinates_together"),
        CheckConstraint("latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180", name="coordinates_on_earth"),
        CheckConstraint("end_time > start_time", name="ends_after_start"),
        CheckConstraint("time_zone <> ''", name="time_zone_not_empty"),
        CheckConstraint(_known("status", Status), name="status_known"),
        CheckConstraint(_known("start_action", Action), name="start_action_known"),
        CheckConstraint(_known("call_kind", Kind), name="call_kind_known"),
        CheckConstraint("(start_action = 'CALL') = (call_kind IS NOT NULL)", name="call_has_kind"),
        CheckConstraint(f"cardinality(reminder_minutes) <= {MAXIMUM_REMINDERS}", name="reminder_count"),
        CheckConstraint(f"1 <= ALL (reminder_minutes) AND {MAXIMUM_REMINDER_MINUTES} >= ALL (reminder_minutes)",
                        name="reminder_range"),
        CheckConstraint("version > 0", name="version_positive"),
        # A page of a group's events, the earliest first.
        Index(None, "group_id", "start_time", "event_id"),
        Index(None, "creator_account_id"),
    )


class Rsvp(Base):
    """One person's current answer. It stays when they leave the group, but is then neither shown nor counted."""

    __tablename__ = "rsvp"

    event_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("event.event_id"), primary_key=True)
    account_id: Mapped[str] = mapped_column(Text, primary_key=True)
    answer: Mapped[str] = mapped_column(Text)
    answer_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP)

    __table_args__ = (
        CheckConstraint("account_id <> ''", name="account_not_empty"),
        CheckConstraint(_known("answer", Answer), name="answer_known"),
        Index(None, "account_id"),
    )


class Journey(Base):
    """One person's way to an event (Circle Day). Never where they are: positions belong to Location alone."""

    __tablename__ = "journey"

    event_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("event.event_id"), primary_key=True)
    account_id: Mapped[str] = mapped_column(Text, primary_key=True)
    #: NULL for somebody who only said that they are there.
    leave_time: Mapped[dt.datetime | None] = mapped_column(TIMESTAMP)
    #: NULL while they are on the way.
    arrive_time: Mapped[dt.datetime | None] = mapped_column(TIMESTAMP)

    __table_args__ = (
        CheckConstraint("account_id <> ''", name="account_not_empty"),
        CheckConstraint("leave_time IS NOT NULL OR arrive_time IS NOT NULL", name="has_a_time"),
        Index(None, "account_id"),
    )


class EventCall(Base):
    """A request to start a group call: for an event's start time, or because somebody triggered it."""

    __tablename__ = "event_call"

    #: The same start or request always has the same ID, so Call starts one call however often it is asked.
    trigger_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    event_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("event.event_id"))
    #: Who starts the call.
    account_id: Mapped[str] = mapped_column(Text)
    call_kind: Mapped[str] = mapped_column(Text)
    #: Not asked again after this: nobody wants to be called for something long past.
    expire_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP)
    #: Set once Call has accepted the request.
    call_id: Mapped[str | None] = mapped_column(Text)
    create_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP, server_default=func.now())

    __table_args__ = (
        CheckConstraint("account_id <> ''", name="account_not_empty"),
        CheckConstraint(_known("call_kind", Kind), name="call_kind_known"),
        CheckConstraint("call_id <> ''", name="call_id_not_empty"),
        Index(None, "event_id"),
        Index(None, "account_id"),
    )


class Poll(Base):
    """A question to the group. Lock this row before closing it; votes only share it."""

    __tablename__ = "poll"

    poll_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    group_id: Mapped[uuid.UUID]
    #: NULL after the creator deleted their account.
    creator_account_id: Mapped[str | None] = mapped_column(Text)
    question: Mapped[str] = mapped_column(Text)
    #: NULL while people can vote.
    close_time: Mapped[dt.datetime | None] = mapped_column(TIMESTAMP)
    #: What became of the result.
    event_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("event.event_id"))
    create_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP, server_default=func.now())

    __table_args__ = (
        CheckConstraint("creator_account_id <> ''", name="creator_not_empty"),
        CheckConstraint(f"char_length(question) BETWEEN 1 AND {QUESTION_LENGTH}", name="question_length"),
        CheckConstraint("event_id IS NULL OR close_time IS NOT NULL", name="event_after_close"),
        Index(None, "group_id", "create_time", "poll_id"),
        Index(None, "creator_account_id"),
    )


class PollOption(Base):
    __tablename__ = "poll_option"

    option_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    poll_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("poll.poll_id"))
    #: The creator's order, from 0.
    position: Mapped[int] = mapped_column(Integer)
    text: Mapped[str] = mapped_column(Text)

    __table_args__ = (
        CheckConstraint(f"char_length(text) BETWEEN 1 AND {OPTION_LENGTH}", name="text_length"),
        UniqueConstraint("poll_id", "option_id"),  # target of the vote's constraint
        UniqueConstraint("poll_id", "position"),
    )


class PollVote(Base):
    """One person's vote. It stays when they leave the group, but is then not counted."""

    __tablename__ = "poll_vote"

    poll_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    account_id: Mapped[str] = mapped_column(Text, primary_key=True)
    option_id: Mapped[uuid.UUID]

    __table_args__ = (
        ForeignKeyConstraint(["poll_id", "option_id"], ["poll_option.poll_id", "poll_option.option_id"]),
        CheckConstraint("account_id <> ''", name="account_not_empty"),
        Index(None, "account_id"),
    )
