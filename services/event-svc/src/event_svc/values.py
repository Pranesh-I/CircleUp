"""What a client may write into an event."""
from __future__ import annotations

import datetime as dt
import math
import zoneinfo
from collections.abc import Iterable
from functools import lru_cache

from google.protobuf.timestamp_pb2 import Timestamp

from circleup.call.v1 import call_pb2
from circleup.event.v1 import event_pb2 as e
from circleup_grpc import InvalidArgument

from .models import (
    ADDRESS_LENGTH,
    DESCRIPTION_LENGTH,
    MAXIMUM_REMINDER_MINUTES,
    MAXIMUM_REMINDERS,
    PLACE_NAME_LENGTH,
    TITLE_LENGTH,
    Action,
    Answer,
    Kind,
)

#: Five years. Further ahead is a typing error.
MAXIMUM_AHEAD = dt.timedelta(days=5 * 366)

ACTIONS = {e.START_ACTION_NOTIFY: Action.NOTIFY, e.START_ACTION_CALL: Action.CALL}
KINDS = {call_pb2.CALL_KIND_AUDIO: Kind.AUDIO, call_pb2.CALL_KIND_VIDEO: Kind.VIDEO}
ANSWERS = {e.RSVP_ANSWER_YES: Answer.YES, e.RSVP_ANSWER_NO: Answer.NO, e.RSVP_ANSWER_MAYBE: Answer.MAYBE}


def text(value: str, name: str, maximum: int) -> str:
    if len(value) > maximum or "\x00" in value:
        raise InvalidArgument(f"{name} must have at most {maximum} characters")
    return value


def title(value: str) -> str:
    value = text(value.strip(), "title", TITLE_LENGTH)
    if not value or not value.isprintable():
        raise InvalidArgument(f"title must have 1 to {TITLE_LENGTH} printable characters")
    return value


def description(value: str) -> str:
    return text(value, "description", DESCRIPTION_LENGTH)


def place(value: e.Place) -> dict[str, str | float | None]:
    """The columns of a place. An empty one is no place."""
    if value.HasField("latitude") != value.HasField("longitude"):
        raise InvalidArgument("latitude and longitude belong together")
    latitude = value.latitude if value.HasField("latitude") else None
    longitude = value.longitude if value.HasField("longitude") else None
    for number, limit in ((latitude, 90), (longitude, 180)):
        if number is not None and not (math.isfinite(number) and abs(number) <= limit):
            raise InvalidArgument("latitude must be within 90 and longitude within 180 degrees")
    return {"place_name": text(value.name, "place.name", PLACE_NAME_LENGTH),
            "place_address": text(value.address, "place.address", ADDRESS_LENGTH),
            "latitude": latitude, "longitude": longitude}


def moment(value: Timestamp, name: str) -> dt.datetime:
    try:
        return value.ToDatetime(tzinfo=dt.timezone.utc)
    except (ValueError, OverflowError):
        raise InvalidArgument(f"{name} is not a valid time") from None


def upcoming(value: Timestamp, now: dt.datetime) -> dt.datetime:
    """A start time that is still to come."""
    start = moment(value, "start_time")
    if not now < start <= now + MAXIMUM_AHEAD:
        raise InvalidArgument("start_time must be in the future, at most five years ahead")
    return start


def duration(start: dt.datetime, end: dt.datetime | None) -> None:
    if end is not None and not start < end <= start + MAXIMUM_AHEAD:
        raise InvalidArgument("end_time must be after start_time")


@lru_cache(maxsize=1)
def _time_zones() -> frozenset[str]:
    return frozenset(zoneinfo.available_timezones())


def time_zone(value: str) -> str:
    """An IANA name, so that every client finds the same daylight-saving changes."""
    if value not in _time_zones():
        raise InvalidArgument("time_zone must be an IANA name such as Asia/Kolkata")
    return value


def action(value: int) -> Action:
    if value not in ACTIONS:
        raise InvalidArgument("The action must be NOTIFY or CALL")
    return ACTIONS[value]  # type: ignore[index]


def kind(value: int, chosen: Action, default: str | None = None) -> str | None:
    """The kind of call: AUDIO unless something else is asked for, and nothing without a call."""
    if chosen is not Action.CALL:
        if value:
            raise InvalidArgument("call_kind is only for the action CALL")
        return None
    if value and value not in KINDS:
        raise InvalidArgument("call_kind is not known")
    return KINDS[value].value if value else default or Kind.AUDIO.value  # type: ignore[index]


def reminders(minutes: Iterable[int]) -> list[int]:
    chosen = sorted(set(minutes), reverse=True)
    if len(chosen) > MAXIMUM_REMINDERS or any(not 1 <= m <= MAXIMUM_REMINDER_MINUTES for m in chosen):
        raise InvalidArgument(
            f"At most {MAXIMUM_REMINDERS} reminders, each 1 to {MAXIMUM_REMINDER_MINUTES} minutes before the start")
    return chosen


def answer(value: int) -> Answer:
    if value not in ANSWERS:
        raise InvalidArgument("answer must be YES, NO or MAYBE")
    return ANSWERS[value]  # type: ignore[index]
