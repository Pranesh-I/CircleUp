"""Push to Android phones through Firebase Cloud Messaging, HTTP v1 (CU-094).

Off unless ``CIRCLEUP_FCM_KEY_FILE`` names the key of a Google service account. The key is a secret: it is read from
a secret file, and neither it nor a push token is ever logged.
"""
from __future__ import annotations

import asyncio
import json
import os
import re
import time
import urllib.error
import urllib.request
from collections.abc import Awaitable, Callable, Mapping
from pathlib import Path
from typing import Any

import jwt

from circleup_grpc import ConfigurationError

from . import texts
from .providers import Outgoing, PermanentFailure, Provider, TemporaryFailure, UnknownAddress
from .store import now

KEY_FILE = "CIRCLEUP_FCM_KEY_FILE"
#: Fixed, and not read from the key file: the signed request must not go anywhere else.
TOKEN_URL = "https://oauth2.googleapis.com/token"  # noqa: S105 - an address
SCOPE = "https://www.googleapis.com/auth/firebase.messaging"
#: Asking for access and sending both fit into the 8 seconds that an attempt has.
HTTP_TIMEOUT = 3.5
#: The app creates these notification channels. Messages have their own, because they appear at the top of the screen.
CHANNEL, MESSAGES = "general", "messages"
_MAX_REPLY = 64 * 1024

#: Sends a POST and returns the status and the JSON object of the reply. Raises OSError if there is no reply.
Post = Callable[[str, Mapping[str, str], bytes], Awaitable[tuple[int, dict[str, Any]]]]


class _NoRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args: Any, **kwargs: Any) -> None:
        return None  # credentials must not follow a redirect elsewhere


_opener = urllib.request.build_opener(_NoRedirects)


async def post(url: str, headers: Mapping[str, str], body: bytes) -> tuple[int, dict[str, Any]]:
    def send() -> tuple[int, dict[str, Any]]:
        if not url.startswith("https://"):
            raise ValueError("only https is allowed")
        request = urllib.request.Request(url, data=body, headers=dict(headers), method="POST")  # noqa: S310 - https only
        try:
            with _opener.open(request, timeout=HTTP_TIMEOUT) as reply:
                return reply.status, _object(reply.read(_MAX_REPLY))
        except urllib.error.HTTPError as error:
            with error:
                return error.code, _object(error.read(_MAX_REPLY))

    return await asyncio.to_thread(send)


def _object(content: bytes) -> dict[str, Any]:
    try:
        value = json.loads(content)
    except ValueError:
        return {}
    return value if isinstance(value, dict) else {}


class Fcm:
    def __init__(self, key: Mapping[str, Any], *, post: Post = post, clock: Callable[[], float] = time.time) -> None:
        try:
            project, self._email, self._key_id = key["project_id"], key["client_email"], key["private_key_id"]
            if key["type"] != "service_account" or not re.fullmatch(r"[a-z0-9-]{4,40}", project):
                raise ValueError
            self._key = jwt.get_algorithm_by_name("RS256").prepare_key(key["private_key"])
        except (KeyError, TypeError, ValueError, jwt.PyJWTError):
            raise ConfigurationError(f"{KEY_FILE} is not the key of a Google service account") from None
        self._url = f"https://fcm.googleapis.com/v1/projects/{project}/messages:send"
        self._post, self._clock = post, clock
        self._access, self._access_until = "", 0.0
        self._lock = asyncio.Lock()

    async def send(self, message: Outgoing) -> str:
        if message.platform != "ANDROID":
            raise PermanentFailure("PLATFORM_NOT_SUPPORTED")
        body = json.dumps({"message": _message(message)}).encode()
        access = await self._access_token()
        status, reply = await self._ask(self._url, {"Authorization": f"Bearer {access}",
                                                    "Content-Type": "application/json; charset=utf-8"}, body)
        if status == 200:
            return str(reply.get("name", "")).rpartition("/")[2]
        code = _error_code(reply)
        if status == 404 and code == "UNREGISTERED":  # the app was removed, or has a new token
            raise UnknownAddress
        if status == 401:
            if self._access == access:
                self._access = ""
            raise TemporaryFailure("NOT_AUTHORIZED")
        if status == 403 and code == "SENDER_ID_MISMATCH":
            # Not UnknownAddress: with the key of another project, every device would be forgotten.
            raise PermanentFailure("OTHER_PROJECT")
        if status in (400, 404):
            raise PermanentFailure("REJECTED")
        raise _temporary(status)

    async def _access_token(self) -> str:
        async with self._lock:
            now = self._clock()
            if self._access and now < self._access_until:
                return self._access
            assertion = jwt.encode({"iss": self._email, "scope": SCOPE, "aud": TOKEN_URL, "iat": int(now),
                                    "exp": int(now) + 3600}, self._key, algorithm="RS256", headers={"kid": self._key_id})
            status, reply = await self._ask(
                TOKEN_URL, {"Content-Type": "application/x-www-form-urlencoded"},
                f"grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion={assertion}".encode())
            access, lifetime = reply.get("access_token"), reply.get("expires_in")
            if status in (400, 401):  # the key was deleted, or this computer's clock is wrong
                raise TemporaryFailure("KEY_REFUSED")
            if status != 200:
                raise _temporary(status)
            if not isinstance(access, str) or not access or not isinstance(lifetime, int):
                raise TemporaryFailure("UNEXPECTED_REPLY")
            self._access, self._access_until = access, now + lifetime - 300
            return access

    async def _ask(self, url: str, headers: Mapping[str, str], body: bytes) -> tuple[int, dict[str, Any]]:
        try:
            return await self._post(url, headers, body)
        except OSError:  # also a timeout and a refused certificate
            raise TemporaryFailure("UNREACHABLE") from None


def _message(message: Outgoing) -> dict[str, Any]:
    """A call goes as data only: the app itself then rings, wakes the screen and shows Accept and Decline, or stops that."""
    kind = message.data.get("kind")
    live, chat = kind in texts.LIVE_KINDS, kind == "CHAT_MESSAGE"
    android: dict[str, Any] = {"priority": "HIGH" if live or chat else "NORMAL"}  # HIGH wakes a sleeping phone
    if message.expire_time is not None:
        android["ttl"] = f"{max(0, int((message.expire_time - now()).total_seconds()))}s"
    result: dict[str, Any] = {"token": message.address, "data": dict(message.data), "android": android}
    if not live:
        result["notification"] = {"title": message.title, "body": message.body}
        # A repeated notification replaces the first one, because it has the same tag. So does the next message of a group.
        tag = f"chat-{message.data.get('group_id')}" if chat else message.delivery_id
        # PRIVATE: a locked phone shows the words only if its owner allows that in the phone's settings.
        android["notification"] = {"channel_id": MESSAGES if chat else CHANNEL, "tag": tag, "visibility": "PRIVATE"}
        if chat:
            result["data"]["tag"] = tag  # what the app goes by while it is in front
    return result


def _error_code(reply: Mapping[str, Any]) -> str:
    error = reply.get("error")
    details = error.get("details") if isinstance(error, dict) else None
    for detail in details if isinstance(details, list) else ():
        if isinstance(detail, dict) and str(detail.get("@type", "")).endswith("google.firebase.fcm.v1.FcmError"):
            return str(detail.get("errorCode", ""))
    return ""


def _temporary(status: int) -> TemporaryFailure:
    if status == 429:
        return TemporaryFailure("RATE_LIMITED")
    return TemporaryFailure("UNAVAILABLE" if status >= 500 else f"HTTP_{status}")


def from_env() -> Provider | None:
    """The provider, or None without a key file. A key file that cannot be used stops the service."""
    path = os.environ.get(KEY_FILE, "")
    if not path:
        return None
    try:
        key = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        raise ConfigurationError(f"{KEY_FILE} cannot be read") from None
    if not isinstance(key, dict):
        raise ConfigurationError(f"{KEY_FILE} is not the key of a Google service account")
    return Fcm(key)
