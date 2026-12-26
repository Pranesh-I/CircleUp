"""Email over SMTP: what is sent, what each answer means, and that the password stays secret. The mail server is a fake."""
from __future__ import annotations

import logging
import smtplib
import ssl

import pytest

from circleup_grpc import ConfigurationError
from notification_svc import smtp, texts
from notification_svc.providers import Outgoing, PermanentFailure, TemporaryFailure

PASSWORD = "secret-mail-password"  # noqa: S105
ADDRESS = "ravi@example.test"
SETTINGS = smtp.Settings("mail.example.test", 465, "circleup@example.test", PASSWORD, "circleup@example.test")


class Server:
    def __init__(self, failure: Exception | None = None) -> None:
        self.failure, self.mails = failure, []

    def deliver(self, settings, mail) -> None:
        assert settings is SETTINGS
        if self.failure:
            raise self.failure
        self.mails.append(mail)


def outgoing(address: str = ADDRESS, name: str = "Weekend hikers") -> Outgoing:
    return Outgoing("delivery-1", address, *texts.direct("GROUP_INVITATION", {"group_name": name}))


async def test_an_invitation_arrives_with_the_same_id_on_every_attempt():
    server = Server()
    provider = smtp.Smtp(SETTINGS, deliver=server.deliver)
    references = [await provider.send(outgoing()) for _ in range(2)]
    first, second = server.mails
    assert references == ["<delivery-1@example.test>"] * 2 == [first["Message-ID"], second["Message-ID"]]
    assert (first["To"], first["From"]) == (ADDRESS, "CircleUp <circleup@example.test>")
    assert first["Subject"] == "Invitation to a group"
    assert "Weekend hikers" in first.get_content()


async def test_a_name_cannot_add_a_header():
    server = Server()
    title, body = texts.direct("ORGANIZATION_INVITATION", {"organization_name": "A\r\nBcc: x@example.test", "token": "t"})
    await smtp.Smtp(SETTINGS, deliver=server.deliver).send(Outgoing("d", ADDRESS, title, body))
    assert server.mails[0]["Bcc"] is None and "Bcc: x@example.test" in server.mails[0]["Subject"]


@pytest.mark.parametrize("address", ["a@b.test, c@d.test", "a@b.test\r\nBcc: c@d.test", "nobody", "é@b.test"])
async def test_an_address_is_exactly_one(address):
    server = Server()
    with pytest.raises(PermanentFailure):
        await smtp.Smtp(SETTINGS, deliver=server.deliver).send(outgoing(address))
    assert server.mails == []


@pytest.mark.parametrize(("failure", "kind", "category"), [
    (smtplib.SMTPAuthenticationError(535, PASSWORD.encode()), TemporaryFailure, "NOT_AUTHORIZED"),
    (smtplib.SMTPRecipientsRefused({ADDRESS: (550, b"no such user")}), PermanentFailure, "REJECTED"),
    (smtplib.SMTPRecipientsRefused({ADDRESS: (451, b"later")}), TemporaryFailure, "UNAVAILABLE"),
    (smtplib.SMTPDataError(554, b"spam"), PermanentFailure, "REJECTED"),
    (smtplib.SMTPConnectError(421, b"busy"), TemporaryFailure, "UNAVAILABLE"),
    (smtplib.SMTPServerDisconnected("gone"), TemporaryFailure, "UNAVAILABLE"),
    (smtplib.SMTPNotSupportedError("no encryption"), PermanentFailure, "NOT_SUPPORTED"),
    (ssl.SSLCertVerificationError("self-signed"), TemporaryFailure, "CERTIFICATE_NOT_TRUSTED"),
    (TimeoutError(), TemporaryFailure, "UNAVAILABLE"),
])
async def test_each_answer_means_later_or_never(failure, kind, category, caplog):
    caplog.set_level(logging.DEBUG)
    with pytest.raises(kind) as info:
        await smtp.Smtp(SETTINGS, deliver=Server(failure).deliver).send(outgoing())
    assert info.value.category == category
    assert info.value.__cause__ is None and info.value.__suppress_context__
    assert PASSWORD not in caplog.text and ADDRESS not in caplog.text


def test_nothing_secret_is_in_the_settings_text():
    assert PASSWORD not in repr(SETTINGS) and "circleup@" not in repr(SETTINGS)


class Connection:
    """In place of smtplib's classes: notes the order of what happens."""

    def __init__(self, steps):
        self.steps = steps

    def __call__(self, host, port, *, timeout, context=None):
        self.steps.append(("connect", port, context and context.verify_mode))
        return self

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return None

    def starttls(self, *, context):
        self.steps.append(("starttls", context.verify_mode))

    def login(self, username, password):
        self.steps.append(("login",))

    def send_message(self, message):
        self.steps.append(("send",))


@pytest.mark.parametrize(("port", "kind", "expected"), [
    (465, "SMTP_SSL", [("connect", 465, ssl.CERT_REQUIRED), ("login",), ("send",)]),
    (587, "SMTP", [("connect", 587, None), ("starttls", ssl.CERT_REQUIRED), ("login",), ("send",)]),
])
def test_the_password_only_goes_through_a_checked_connection(monkeypatch, port, kind, expected):
    steps: list[tuple] = []
    monkeypatch.setattr(smtp.smtplib, kind, Connection(steps))
    smtp.deliver(smtp.Settings("mail.example.test", port, "u", PASSWORD, "u@example.test"), smtp.EmailMessage())
    assert steps == expected


def test_it_is_off_without_a_server_and_stops_the_service_when_it_is_half_set_up(monkeypatch, tmp_path):
    for name in (smtp.HOST, smtp.PORT, smtp.USERNAME, smtp.PASSWORD_FILE, smtp.SENDER):
        monkeypatch.delenv(name, raising=False)
    assert smtp.from_env() is None
    file = tmp_path / "password"
    file.write_text(PASSWORD + "\n")
    good = {smtp.HOST: "mail.example.test", smtp.USERNAME: "circleup@example.test", smtp.PASSWORD_FILE: str(file)}
    for name, value in good.items():
        monkeypatch.setenv(name, value)
    assert isinstance(smtp.from_env(), smtp.Smtp)
    bad = {smtp.PORT: "25", smtp.USERNAME: "", smtp.PASSWORD_FILE: str(tmp_path / "none"), smtp.SENDER: "a, b"}
    for name, value in bad.items():
        with monkeypatch.context() as one, pytest.raises(ConfigurationError) as info:
            one.setenv(name, value)
            smtp.from_env()
        assert name in str(info.value) and PASSWORD not in str(info.value)
