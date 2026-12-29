"""What the bucket contains, and what a client gets to reach one object. Needs no storage library.

``incoming/<id>`` is what a client uploads. A signed upload link reaches only this name. ``photos/<id>`` holds
bytes that Media has checked and stored itself, ``thumbnails/<id>`` what Media made from them.
A signed link is a password for one object: never log it.
"""
from __future__ import annotations

import datetime as dt
import uuid
from dataclasses import dataclass


def incoming(upload_id: uuid.UUID | str) -> str:
    return f"incoming/{upload_id}"


def original(photo_id: uuid.UUID | str) -> str:
    return f"photos/{photo_id}"


def thumbnail(photo_id: uuid.UUID | str) -> str:
    return f"thumbnails/{photo_id}"


@dataclass(frozen=True)
class SignedLink:
    method: str
    url: str
    #: The client must send exactly these: they are part of the signature.
    headers: dict[str, str]
    expire_time: dt.datetime

    def __repr__(self) -> str:
        return f"SignedLink({self.method}, expires {self.expire_time.isoformat()})"
