"""Push through Firebase: what is sent, what each answer means, and that the key stays secret. Google is a fake."""
from __future__ import annotations

import datetime as dt
import json
import logging
import urllib.parse

import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa

from circleup_grpc import ConfigurationError
from notification_svc import fcm, texts
from notification_svc.providers import Outgoing, PermanentFailure, TemporaryFailure, UnknownAddress
from notification_svc.store import now

PRIVATE = rsa.generate_private_key(public_exponent=65537, key_size=2048)
KEY = {
    "type": "service_account", "project_id": "circleup-test", "client_email": "push@example.test", "private_key_id": "k1",
    "private_key": PRIVATE.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                         serialization.NoEncryption()).decode(),
    "token_uri": "https://attacker.example/token",
}
PUSH_TOKEN = "secret-push-token"  # noqa: S105


class Google:
    def __init__(self) -> None:
        self.requests: list[tuple[str, dict, bytes]] = []
        self.token_answer: object = (200, {"access_token": "access-1", "expires_in": 3599})
        self.answer: object = (200, {"name": "projects/circleup-test/messages/0:123"})

    async def post(self, url, headers, body):
        self.requests.append((url, dict(headers), body))
        answer = self.token_answer if url == fcm.TOKEN_URL else self.answer
        if isinstance(answer, Exception):
            raise answer
        return answer

    def to(self, part: str) -> list[tuple[str, dict, bytes]]:
        return [r for r in self.requests if part in r[0]]

    @property
    def message(self) -> dict:
        return json.loads(self.to("fcm.googleapis.com")[-1][2])["message"]


@pytest.fixture
def google():
    return Google()


def outgoing(kind="INCOMING_CALL", *, platform="ANDROID", seconds: float | None = 40, **data) -> Outgoing:
    title, body = texts.NOTICES[kind]
    return Outgoing("delivery-1", PUSH_TOKEN, title, body, {"kind": kind, **data}, platform,
                    None if seconds is None else now() + dt.timedelta(seconds=seconds))


def error(status: int, code: str = "") -> tuple[int, dict]:
    details = [{"@type": "type.googleapis.com/google.firebase.fcm.v1.FcmError", "errorCode": code}] if code else []
    return status, {"error": {"code": status, "message": PUSH_TOKEN, "details": details}}


async def test_a_call_wakes_the_phone_and_rings_only_while_it_is_going_on(google):
    reference = await fcm.Fcm(KEY, post=google.post).send(outgoing(call_id="c1", group_id="g1", call_kind="VIDEO"))
    assert reference == "0:123"
    url, headers, _ = google.to("fcm.googleapis.com")[0]
    assert url == "https://fcm.googleapis.com/v1/projects/circleup-test/messages:send"
    assert headers["Authorization"] == "Bearer access-1"
    message, android = google.message, google.message["android"]
    assert message["token"] == PUSH_TOKEN
    assert "notification" not in message and "notification" not in android, "it would show without Accept"
    assert message["data"] == {"kind": "INCOMING_CALL", "call_id": "c1", "group_id": "g1", "call_kind": "VIDEO"}
    assert android["priority"] == "HIGH"
    assert 35 <= int(android["ttl"].removesuffix("s")) <= 40


async def test_the_end_of_a_call_also_wakes_the_phone_to_stop_the_ringing(google):
    await fcm.Fcm(KEY, post=google.post).send(outgoing("CALL_ENDED", call_id="c1"))
    assert google.message["android"]["priority"] == "HIGH" and "notification" not in google.message
    assert google.message["data"] == {"kind": "CALL_ENDED", "call_id": "c1"}


async def test_other_messages_are_quiet_and_a_repeated_one_replaces_itself(google):
    await fcm.Fcm(KEY, post=google.post).send(outgoing("EXPENSE_CHANGED", seconds=None))
    android = google.message["android"]
    assert android["priority"] == "NORMAL" and "ttl" not in android
    title, body = texts.NOTICES["EXPENSE_CHANGED"]
    assert google.message["notification"] == {"title": title, "body": body}
    assert android["notification"]["tag"] == "delivery-1" and android["notification"]["channel_id"] == "general"


async def test_a_new_message_wakes_the_phone_and_replaces_the_one_before_of_its_group(google):
    await fcm.Fcm(KEY, post=google.post).send(outgoing("CHAT_MESSAGE", group_id="g1"))
    android = google.message["android"]
    assert android["priority"] == "HIGH"
    assert android["notification"] == {"channel_id": "messages", "tag": "chat-g1", "visibility": "PRIVATE"}
    assert google.message["data"] == {"kind": "CHAT_MESSAGE", "group_id": "g1", "tag": "chat-g1"}


async def test_the_time_to_live_is_never_negative(google):
    await fcm.Fcm(KEY, post=google.post).send(outgoing(seconds=-5))
    assert google.message["android"]["ttl"] == "0s"


async def test_access_is_signed_with_the_key_asked_for_only_at_google_and_reused(google):
    clock = [1_800_000_000.0]
    provider = fcm.Fcm(KEY, post=google.post, clock=lambda: clock[0])
    await provider.send(outgoing())
    await provider.send(outgoing())
    asked = google.to("token")
    assert [url for url, _, _ in asked] == ["https://oauth2.googleapis.com/token"], "the key file cannot name another place"
    form = urllib.parse.parse_qs(asked[0][2].decode())
    assert form["grant_type"] == ["urn:ietf:params:oauth:grant-type:jwt-bearer"]
    claims = jwt.decode(form["assertion"][0], PRIVATE.public_key(), algorithms=["RS256"], audience=fcm.TOKEN_URL,
                        options={"verify_exp": False, "verify_iat": False})
    assert (claims["iss"], claims["scope"], claims["exp"] - claims["iat"]) == ("push@example.test", fcm.SCOPE, 3600)
    clock[0] += 3599 - 299
    await provider.send(outgoing())
    assert len(google.to("token")) == 2, "it is renewed before it ends"


@pytest.mark.parametrize(("answer", "failure", "category"), [
    (error(404, "UNREGISTERED"), UnknownAddress, "UNKNOWN_ADDRESS"),
    (error(404), PermanentFailure, "REJECTED"),
    (error(400, "INVALID_ARGUMENT"), PermanentFailure, "REJECTED"),
    (error(403, "SENDER_ID_MISMATCH"), PermanentFailure, "OTHER_PROJECT"),
    (error(403), TemporaryFailure, "HTTP_403"),
    (error(429, "QUOTA_EXCEEDED"), TemporaryFailure, "RATE_LIMITED"),
    (error(503, "UNAVAILABLE"), TemporaryFailure, "UNAVAILABLE"),
    ((500, {"error": "text"}), TemporaryFailure, "UNAVAILABLE"),
    (TimeoutError(PUSH_TOKEN), TemporaryFailure, "UNREACHABLE"),
])
async def test_what_a_refusal_means(google, answer, failure, category):
    google.answer = answer
    with pytest.raises(failure) as info:
        await fcm.Fcm(KEY, post=google.post).send(outgoing())
    assert type(info.value) is failure and info.value.category == category


async def test_refused_access_is_asked_for_again_at_the_next_attempt(google):
    provider = fcm.Fcm(KEY, post=google.post)
    google.answer = error(401)
    with pytest.raises(TemporaryFailure, match="NOT_AUTHORIZED"):
        await provider.send(outgoing())
    google.answer = (200, {"name": "projects/circleup-test/messages/2"})
    assert await provider.send(outgoing()) == "2"
    assert len(google.to("token")) == 2


@pytest.mark.parametrize(("answer", "category"), [
    ((400, {"error": "invalid_grant"}), "KEY_REFUSED"), ((503, {}), "UNAVAILABLE"),
    ((200, {}), "UNEXPECTED_REPLY"), (OSError("down"), "UNREACHABLE"),
])
async def test_without_access_nothing_is_sent_and_it_is_tried_again(google, answer, category):
    google.token_answer = answer
    with pytest.raises(TemporaryFailure, match=category):
        await fcm.Fcm(KEY, post=google.post).send(outgoing())
    assert not google.to("fcm.googleapis.com")


@pytest.mark.parametrize("platform", ["IOS", "WEB", ""])
async def test_only_android_is_supported(google, platform):
    with pytest.raises(PermanentFailure, match="PLATFORM_NOT_SUPPORTED"):
        await fcm.Fcm(KEY, post=google.post).send(outgoing(platform=platform))
    assert not google.requests


async def test_nothing_secret_is_logged(google, caplog):
    caplog.set_level(logging.DEBUG)
    provider = fcm.Fcm(KEY, post=google.post)
    await provider.send(outgoing())
    google.answer = error(400)
    with pytest.raises(PermanentFailure) as info:
        await provider.send(outgoing())
    seen = caplog.text + repr(provider) + repr(info.value)
    assert not any(secret in seen for secret in (PUSH_TOKEN, "access-1", "PRIVATE KEY"))


async def test_only_https():
    with pytest.raises(ValueError, match="https"):
        await fcm.post("http://localhost/", {}, b"")


def test_the_key_comes_from_a_file_and_is_optional(monkeypatch, tmp_path):
    monkeypatch.delenv(fcm.KEY_FILE, raising=False)
    assert fcm.from_env() is None
    file = tmp_path / "key.json"
    file.write_text(json.dumps(KEY))
    monkeypatch.setenv(fcm.KEY_FILE, str(file))
    assert isinstance(fcm.from_env(), fcm.Fcm)


@pytest.mark.parametrize("content", [
    None, "not json SECRET", '["SECRET"]', '{"private_key": "SECRET"}', json.dumps({**KEY, "private_key": "SECRET"}),
    json.dumps({**KEY, "project_id": "../SECRET"}), json.dumps({**KEY, "type": "SECRET"}),
])
def test_a_bad_key_file_stops_the_service_without_showing_it(monkeypatch, tmp_path, content):
    file = tmp_path / "key.json"
    if content is not None:
        file.write_text(content)
    monkeypatch.setenv(fcm.KEY_FILE, str(file))
    with pytest.raises(ConfigurationError) as info:
        fcm.from_env()
    assert fcm.KEY_FILE in str(info.value) and "SECRET" not in str(info.value)
