"""Opaque page tokens. A page starts after the last row of the previous one, so inserts never repeat a row."""
from __future__ import annotations

import base64
import binascii
import datetime as dt
import json
import uuid

from circleup_grpc import InvalidArgument

DEFAULT_SIZE = 50
MAXIMUM_SIZE = 100

Position = tuple[dt.datetime, uuid.UUID]


def size(page_size: int) -> int:
    if page_size < 0:
        raise InvalidArgument("page_size must not be negative")
    return min(page_size or DEFAULT_SIZE, MAXIMUM_SIZE)


def token(*parts: str) -> str:
    return base64.urlsafe_b64encode(json.dumps(parts).encode()).decode()


def after_event(page_token: str) -> Position | None:
    if not page_token:
        return None
    time, row = _parts(page_token, 2)
    try:
        position = dt.datetime.fromisoformat(time), uuid.UUID(row)
    except ValueError:
        raise _invalid() from None
    if position[0].tzinfo is None:
        raise _invalid()
    return position


def after_account(page_token: str) -> str:
    return _parts(page_token, 1)[0] if page_token else ""


def _parts(page_token: str, count: int) -> list[str]:
    try:
        parts = json.loads(base64.urlsafe_b64decode(page_token.encode("ascii")))
    except (ValueError, binascii.Error, RecursionError):
        raise _invalid() from None
    if not isinstance(parts, list) or len(parts) != count or not all(isinstance(p, str) and "\x00" not in p for p in parts):
        raise _invalid()
    return parts


def _invalid() -> InvalidArgument:
    return InvalidArgument("page_token is not valid")
