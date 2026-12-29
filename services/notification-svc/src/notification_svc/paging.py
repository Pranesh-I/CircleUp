"""Opaque page tokens. A page starts after the last row of the previous one, so inserts never repeat a row."""
from __future__ import annotations

import base64
import binascii
import datetime as dt
import json
import uuid

from circleup_grpc import InvalidArgument

from .store import Position

DEFAULT_SIZE = 50
MAXIMUM_SIZE = 100


def read(page_size: int, page_token: str) -> tuple[int, Position | None]:
    if page_size < 0:
        raise InvalidArgument("page_size must not be negative")
    size = min(page_size or DEFAULT_SIZE, MAXIMUM_SIZE)
    if not page_token:
        return size, None
    try:
        time, row = json.loads(base64.urlsafe_b64decode(page_token.encode("ascii")))
        after = dt.datetime.fromisoformat(time), uuid.UUID(row)
        if after[0].tzinfo is None:
            raise ValueError
    except (ValueError, TypeError, AttributeError, binascii.Error, RecursionError):
        raise InvalidArgument("page_token is not valid") from None
    return size, after


def token(position: Position) -> str:
    return base64.urlsafe_b64encode(json.dumps([position[0].isoformat(), str(position[1])]).encode()).decode()
