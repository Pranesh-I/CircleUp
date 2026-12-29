"""Checks of what a client sends, conversions and page tokens."""
from __future__ import annotations

import base64
import binascii
import datetime as dt
import json
import uuid

from google.protobuf.timestamp_pb2 import Timestamp

from circleup_grpc import InvalidArgument

DEFAULT_SIZE = 50
MAXIMUM_SIZE = 100
#: Start time and ID of the last call of a page.
Position = tuple[dt.datetime, uuid.UUID]


def timestamp(value: dt.datetime | None) -> Timestamp | None:
    if value is None:
        return None
    result = Timestamp()
    result.FromDatetime(value)
    return result


def identifier(text: str, name: str) -> uuid.UUID:
    try:
        return uuid.UUID(text)
    except ValueError:
        raise InvalidArgument(f"{name} is not valid") from None


def page(size: int, token: str) -> tuple[int, Position | None]:
    if size < 0:
        raise InvalidArgument("page_size must not be negative")
    size = min(size or DEFAULT_SIZE, MAXIMUM_SIZE)
    if not token:
        return size, None
    try:
        time, row = json.loads(base64.urlsafe_b64decode(token.encode("ascii")))
        after = dt.datetime.fromisoformat(time), uuid.UUID(row)
        if after[0].tzinfo is None:
            raise ValueError
    except (ValueError, TypeError, AttributeError, binascii.Error, RecursionError):
        raise InvalidArgument("page_token is not valid") from None
    return size, after


def page_token(position: Position) -> str:
    return base64.urlsafe_b64encode(json.dumps([position[0].isoformat(), str(position[1])]).encode()).decode()
