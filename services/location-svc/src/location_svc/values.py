"""Checks of what a client sends, and conversions. Error messages never repeat a coordinate."""
from __future__ import annotations

import datetime as dt
import math
import unicodedata
import uuid
from dataclasses import dataclass, field

from google.protobuf.timestamp_pb2 import Timestamp

from circleup.location.v1 import location_pb2 as l
from circleup_grpc import InvalidArgument

#: A phone's clock may be ahead of the server's by this much.
CLOCK_LEEWAY = dt.timedelta(minutes=1)
#: Half the Earth's circumference. A larger radius says nothing.
MAX_ACCURACY = 20_100_000.0
MAX_LABEL = 100


@dataclass(frozen=True)
class Place:
    """Hidden from ``repr``, so that no log line or traceback shows coordinates."""

    latitude: float = field(repr=False)
    longitude: float = field(repr=False)
    accuracy_meters: float = field(repr=False)
    capture_time: dt.datetime = field(repr=False)

    def message(self) -> l.Position:
        return l.Position(latitude=self.latitude, longitude=self.longitude, accuracy_meters=self.accuracy_meters,
                          capture_time=timestamp(self.capture_time))


def in_range(latitude: float, longitude: float, accuracy_meters: float) -> bool:
    return (all(map(math.isfinite, (latitude, longitude, accuracy_meters)))
            and abs(latitude) <= 90 and abs(longitude) <= 180 and 0 <= accuracy_meters <= MAX_ACCURACY)


def timestamp(value: dt.datetime) -> Timestamp:
    result = Timestamp()
    result.FromDatetime(value)
    return result


def identifier(text: str, name: str) -> uuid.UUID:
    try:
        return uuid.UUID(text)
    except ValueError:
        raise InvalidArgument(f"{name} is not valid") from None


def place(message: l.Position, now: dt.datetime) -> Place:
    if not message.HasField("capture_time"):
        raise InvalidArgument("position needs a capture_time")
    numbers = message.latitude, message.longitude, message.accuracy_meters
    if not in_range(*numbers):
        raise InvalidArgument("position is out of range")
    try:
        captured = message.capture_time.ToDatetime(tzinfo=dt.UTC)
    except (ValueError, OverflowError):
        raise InvalidArgument("capture_time is not valid") from None
    if captured > now + CLOCK_LEEWAY:
        raise InvalidArgument("capture_time is in the future")
    return Place(*numbers, captured)


def label(text: str) -> str:
    text = text.strip()
    if len(text) > MAX_LABEL or any(unicodedata.category(c) in ("Cc", "Cs", "Zl", "Zp") for c in text):
        raise InvalidArgument(f"label must be one line of at most {MAX_LABEL} characters")
    return text
