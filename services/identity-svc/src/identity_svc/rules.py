"""Pure rules: ages, addresses, names, tokens and pages. No database and no clock."""
from __future__ import annotations

import base64
import binascii
import datetime as dt
import hashlib
import json
import re
import unicodedata
import uuid
from collections.abc import Iterable

from circleup_grpc import InvalidArgument

#: OPEN-01. Rules may raise it, never lower it.
GLOBAL_MINIMUM_AGE = 18
_EMAIL = re.compile(r"[^@\s,;<>\"()\[\]:\\]{1,64}@(?=.{1,255}$)[a-z0-9-]+(\.[a-z0-9-]+)+")
_PHONE = re.compile(r"\+[1-9][0-9]{7,14}")
_DATE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
_REGION = re.compile(r"[A-Z]{2}(-[A-Z0-9]{1,3})?")


def completed_years(born: dt.date, today: dt.date) -> int:
    """Age on ``today``. A 29 February birthday counts from 1 March in other years."""
    return today.year - born.year - ((today.month, today.day) < (born.month, born.day))


def age_allowed(born: dt.date | None, today: dt.date, minimum: int | None, maximum: int | None) -> bool:
    if born is None:
        return False
    age = completed_years(born, today)
    return (minimum is None or age >= minimum) and (maximum is None or age <= maximum)


def birth_date(text: str, today: dt.date) -> dt.date:
    try:
        born = dt.date.fromisoformat(text) if _DATE.fullmatch(text) else None
    except ValueError:
        born = None
    if born is None or born > today or completed_years(born, today) > 130:
        raise InvalidArgument("The date of birth must be a real date such as 1990-12-31")
    return born


def label(text: str, what: str, limit: int = 100) -> str:
    """A trimmed, visible, single-line name or reason."""
    text = unicodedata.normalize("NFC", text).strip()
    if not text or len(text) > limit:
        raise InvalidArgument(f"The {what} must have 1 to {limit} characters")
    # Control characters, line breaks and direction overrides can make one name look like another.
    if any(unicodedata.category(c) in ("Cc", "Zl", "Zp", "Cs") or c in "\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069"
           for c in text):
        raise InvalidArgument(f"The {what} contains characters that are not allowed")
    return text


def region(text: str) -> str:
    if not _REGION.fullmatch(text):
        raise InvalidArgument("The region must be a code such as IN or IN-KA")
    return text


def address(kind: str, text: str) -> str:
    text = text.strip().lower() if kind == "EMAIL" else text.strip()
    if not (_EMAIL if kind == "EMAIL" else _PHONE).fullmatch(text):
        raise InvalidArgument("The address must be an email address, or a phone number such as +911234567890")
    return text


def provider_contacts(contacts: Iterable[str]) -> list[tuple[str, str]]:
    """Normalize ``email:...`` and ``phone:...`` from the signed principal; skip what cannot be used."""
    result = []
    for contact in contacts:
        kind, _, value = contact.partition(":")
        try:
            result.append((kind.upper(), address(kind.upper(), value)))
        except InvalidArgument:
            continue
    return result


def masked(kind: str, value: str) -> str:
    if kind == "EMAIL":
        name, _, domain = value.partition("@")
        return f"{name[0]}***@{domain}"
    return f"{value[:3]}***{value[-2:]}"


def identifier(text: str) -> uuid.UUID | None:
    """The UUID in canonical form, or None. An unusable ID is treated like an unknown one."""
    try:
        value = uuid.UUID(text)
    except ValueError:
        return None
    return value if str(value) == text else None


def digest(secret: str) -> bytes:
    return hashlib.sha256(secret.encode()).digest()


def page_size(requested: int) -> int:
    if requested < 0:
        raise InvalidArgument("The page size cannot be negative")
    return min(requested or 50, 100)


def page_token(time: dt.datetime, key: uuid.UUID) -> str:
    return base64.urlsafe_b64encode(json.dumps([time.isoformat(), str(key)]).encode()).decode()


def page_start(token: str) -> tuple[dt.datetime, uuid.UUID] | None:
    if not token:
        return None
    try:
        time, key = json.loads(base64.b64decode(token, altchars=b"-_", validate=True))
        start = dt.datetime.fromisoformat(time), uuid.UUID(key)
        if start[0].tzinfo is None:
            raise ValueError
        return start
    except (ValueError, TypeError, AttributeError, binascii.Error):
        raise InvalidArgument("The page token is not valid") from None
