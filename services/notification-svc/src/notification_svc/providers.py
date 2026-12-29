"""What Notification needs from an email, SMS or push provider (CU-091, CU-093, CU-094).

Push to Android has ``fcm.py`` and email has ``smtp.py``. Each is off without its settings. SMS has none, because there
is no account for it yet. A provider is one class per channel with the method below; the rest of the service does not
change. Its credentials belong in secret files, like the database password.
"""
from __future__ import annotations

import datetime as dt
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Protocol


@dataclass(frozen=True)
class Outgoing:
    """One message to one address or device."""

    #: The same on every attempt. Give it to the provider as its idempotency, collapse or message ID where it has
    #: one: after a crash between sending and storing the result, the same message is sent again.
    delivery_id: str
    #: An email address, a phone number or a push token. Never log it.
    address: str = field(repr=False)
    title: str = field(repr=False)
    body: str = field(repr=False)
    #: For push: identifiers that the app uses to open the right page.
    data: Mapping[str, str] = field(default_factory=dict, repr=False)
    #: ANDROID, IOS or WEB. Only for push.
    platform: str = ""
    #: Pass it on as the message's time to live: a phone that is off must not ring an hour later.
    expire_time: dt.datetime | None = None


class Provider(Protocol):
    async def send(self, message: Outgoing) -> str:
        """Hand the message over and return the provider's reference for it.

        Raise ``TemporaryFailure`` to be asked again later, or ``PermanentFailure``. Must not log the message.
        """
        ...


class DeliveryFailure(Exception):
    """``category`` is stored and logged: a short constant such as ``RATE_LIMITED``, never the provider's text."""

    def __init__(self, category: str) -> None:
        if not category.replace("_", "").isalnum() or category != category.upper() or len(category) > 40:
            raise ValueError("category must be UPPER_SNAKE_CASE")
        super().__init__(category)
        self.category = category


class TemporaryFailure(DeliveryFailure):
    pass


class PermanentFailure(DeliveryFailure):
    pass


class UnknownAddress(PermanentFailure):
    """The provider says that this address or push token does not exist any more. A device with it is forgotten."""

    def __init__(self) -> None:
        super().__init__("UNKNOWN_ADDRESS")


@dataclass(frozen=True)
class Providers:
    #: None: there is no provider for this channel.
    push: Provider | None = None
    email: Provider | None = None
    sms: Provider | None = None

    def of(self, channel: str) -> Provider | None:
        return {"PUSH": self.push, "EMAIL": self.email, "SMS": self.sms}[channel]
