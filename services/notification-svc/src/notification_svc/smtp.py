"""Email through the mail server of any provider, over SMTP (CU-091).

Off unless ``CIRCLEUP_SMTP_HOST`` names a server. The password is a secret: it is read from the file that
``CIRCLEUP_SMTP_PASSWORD_FILE`` names. Neither it, an address nor the text of a message is ever logged. The connection is
always encrypted, and the certificate of the server is always checked.
"""
from __future__ import annotations

import asyncio
import os
import re
import smtplib
import ssl
from collections.abc import Callable
from dataclasses import dataclass, field
from email.message import EmailMessage
from email.utils import formatdate
from pathlib import Path

from circleup_grpc import ConfigurationError

from .providers import Outgoing, PermanentFailure, Provider, TemporaryFailure

HOST, PORT = "CIRCLEUP_SMTP_HOST", "CIRCLEUP_SMTP_PORT"
USERNAME, PASSWORD_FILE, SENDER = "CIRCLEUP_SMTP_USERNAME", "CIRCLEUP_SMTP_PASSWORD_FILE", "CIRCLEUP_SMTP_FROM"
#: 465 is encrypted from the first byte. 587 switches to encryption before anything is sent.
PORTS = (465, 587)
#: For each answer of the server. The whole attempt has 8 seconds.
SMTP_TIMEOUT = 4.0
_ADDRESS = re.compile(r"[!-~]{1,64}@[A-Za-z0-9.-]{1,253}")


@dataclass(frozen=True)
class Settings:
    host: str
    port: int
    username: str = field(repr=False)
    password: str = field(repr=False)
    sender: str = field(repr=False)


#: Hands one message over. Blocks, and raises what ``smtplib`` raises.
Deliver = Callable[[Settings, EmailMessage], None]


def deliver(settings: Settings, message: EmailMessage) -> None:
    context = ssl.create_default_context()
    if settings.port == 465:
        with smtplib.SMTP_SSL(settings.host, settings.port, timeout=SMTP_TIMEOUT, context=context) as server:
            server.login(settings.username, settings.password)
            server.send_message(message)
        return
    with smtplib.SMTP(settings.host, settings.port, timeout=SMTP_TIMEOUT) as server:
        server.starttls(context=context)  # raises if the server has no encryption
        server.login(settings.username, settings.password)
        server.send_message(message)


class Smtp:
    def __init__(self, settings: Settings, *, deliver: Deliver = deliver) -> None:
        self._settings, self._deliver = settings, deliver

    async def send(self, message: Outgoing) -> str:
        reference = f"<{message.delivery_id}@{self._settings.sender.rpartition('@')[2]}>"
        try:
            await asyncio.to_thread(self._deliver, self._settings, self._compose(message, reference))
        except smtplib.SMTPAuthenticationError:
            raise TemporaryFailure("NOT_AUTHORIZED") from None
        except smtplib.SMTPRecipientsRefused as refused:
            raise _failure(min(code for code, _ in refused.recipients.values())) from None
        except smtplib.SMTPResponseException as answer:
            raise _failure(answer.smtp_code) from None
        except smtplib.SMTPNotSupportedError:
            raise PermanentFailure("NOT_SUPPORTED") from None
        except ssl.SSLCertVerificationError:
            # Also an antivirus that opens encrypted connections. Nothing was sent, and nothing is sent without the check.
            raise TemporaryFailure("CERTIFICATE_NOT_TRUSTED") from None
        except (smtplib.SMTPException, OSError):
            raise TemporaryFailure("UNAVAILABLE") from None
        return reference

    def _compose(self, message: Outgoing, reference: str) -> EmailMessage:
        if not _ADDRESS.fullmatch(message.address):
            raise PermanentFailure("REJECTED")  # before it could become a second recipient or header
        mail = EmailMessage()
        mail["From"] = f"CircleUp <{self._settings.sender}>"
        mail["To"] = message.address
        mail["Subject"] = " ".join(message.title.split())
        mail["Date"] = formatdate()
        mail["Message-ID"] = reference  # the same on every attempt
        mail["Auto-Submitted"] = "auto-generated"
        mail.set_content(message.body)
        return mail


def _failure(code: int) -> PermanentFailure | TemporaryFailure:
    """4xx means later, 5xx means never."""
    return PermanentFailure("REJECTED") if 500 <= code < 600 else TemporaryFailure("UNAVAILABLE")


def from_env() -> Provider | None:
    """The provider, or None without a server. Settings that cannot be used stop the service."""
    host = os.environ.get(HOST, "")
    if not host:
        return None
    username, port = os.environ.get(USERNAME, ""), os.environ.get(PORT, "") or "465"
    sender = os.environ.get(SENDER, "") or username
    if not username or not _ADDRESS.fullmatch(sender):
        raise ConfigurationError(f"{USERNAME} and {SENDER} must name the account and the address that send")
    if port not in map(str, PORTS):
        raise ConfigurationError(f"{PORT} must be 465 or 587")
    try:
        password = Path(os.environ.get(PASSWORD_FILE, "")).read_text(encoding="utf-8").strip()
    except (OSError, ValueError):
        password = ""
    if not password:
        raise ConfigurationError(f"{PASSWORD_FILE} cannot be read")
    return Smtp(Settings(host, int(port), username, password, sender))
