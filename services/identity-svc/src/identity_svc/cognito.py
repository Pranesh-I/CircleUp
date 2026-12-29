"""Checks Cognito access tokens and reads the verified contacts of a sign-in (CU-023).

Signature, issuer, expiry, token type and app client are all checked here. An
access token has no ``aud`` claim; Cognito names the app client in ``client_id``.
"""
from __future__ import annotations

import asyncio
import datetime as dt
import json
import logging
import time
import urllib.error
import urllib.request
from collections.abc import Awaitable, Callable
from typing import Any

import jwt

from circleup_grpc import Unauthenticated, Unavailable

from .config import IdentitySettings
from .runtime import SignIn

#: Clock difference accepted between Cognito and this host.
LEEWAY_SECONDS = 10
#: Keys are fetched again after this time, and sooner when a token names an unknown key.
KEYS_LIFETIME_SECONDS = 3600.0
#: Unknown keys cannot make this service call Cognito more often than this.
KEYS_RETRY_SECONDS = 30.0
_MAX_REPLY = 256 * 1024

log = logging.getLogger("identity_svc.cognito")
#: Fetches a JSON document. The second argument is an access token, or empty.
Fetch = Callable[[str, str], Awaitable[dict[str, Any]]]


class _NoRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args: Any, **kwargs: Any) -> None:
        return None  # an access token must not follow a redirect elsewhere


_opener = urllib.request.build_opener(_NoRedirects)


async def fetch_json(url: str, token: str = "") -> dict[str, Any]:
    def get() -> dict[str, Any]:
        if not url.startswith("https://"):
            raise ValueError("only https is allowed")
        headers = {"Accept": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})}
        request = urllib.request.Request(url, headers=headers)  # noqa: S310 - https only, checked above
        with _opener.open(request, timeout=3) as reply:
            return json.loads(reply.read(_MAX_REPLY))

    return await asyncio.to_thread(get)


class CognitoTokens:
    def __init__(self, settings: IdentitySettings, *, fetch: Fetch = fetch_json,
                 clock: Callable[[], float] = time.monotonic) -> None:
        self._issuer, self._clients = settings.issuer, settings.client_ids
        self._fetch, self._clock = fetch, clock
        self._keys: dict[str, Any] = {}
        self._fetched = self._tried = float("-inf")
        self._lock = asyncio.Lock()
        self._userinfo = ""

    async def verify(self, token: str) -> SignIn:
        """Return the sign-in, or raise Unauthenticated without saying which check failed."""
        try:
            header = jwt.get_unverified_header(token)
            if header.get("alg") != "RS256" or not isinstance(header.get("kid"), str):
                raise jwt.InvalidTokenError("unexpected header")
            claims = jwt.decode(
                token, await self._key(header["kid"]), algorithms=["RS256"], issuer=self._issuer, leeway=LEEWAY_SECONDS,
                options={"require": ["exp", "iat", "iss", "sub", "auth_time", "client_id", "token_use"], "verify_aud": False})
            if claims["token_use"] != "access" or claims["client_id"] not in self._clients:  # noqa: S105
                raise jwt.InvalidTokenError("not an access token of an accepted client")
            if not isinstance(claims["sub"], str) or not claims["sub"]:
                raise jwt.InvalidTokenError("no subject")
            signed_in = dt.datetime.fromtimestamp(int(claims["auth_time"]), dt.timezone.utc)
        except (jwt.PyJWTError, ValueError, TypeError, OverflowError) as error:
            log.info("access token refused", extra={"error_type": type(error).__name__})
            raise Unauthenticated("The access token is not valid") from None
        return SignIn(claims["sub"], signed_in)

    async def _key(self, kid: str) -> Any:
        if not self._issuer:
            raise jwt.InvalidTokenError("no issuer is configured")
        async with self._lock:
            now = self._clock()
            stale = now - self._fetched > KEYS_LIFETIME_SECONDS
            if (stale or kid not in self._keys) and now - self._tried >= KEYS_RETRY_SECONDS:
                self._tried = now
                try:
                    document = await self._fetch(f"{self._issuer}/.well-known/jwks.json", "")
                    self._keys = {k["kid"]: jwt.PyJWK(k, algorithm="RS256").key for k in document["keys"]
                                  if k.get("kty") == "RSA"}
                    self._fetched = now
                except (OSError, ValueError, KeyError, TypeError, jwt.PyJWTError) as error:
                    log.warning("Cognito keys could not be fetched", extra={"error_type": type(error).__name__})
            if not self._keys:
                self._tried = float("-inf")  # nothing works without keys, so do not wait
                raise Unavailable("Sign-in cannot be checked at the moment")
        if kid not in self._keys:
            raise jwt.InvalidTokenError("unknown key")
        return self._keys[kid]

    async def verified_contacts(self, token: str, subject: str) -> list[str]:
        """Contacts that Cognito verified, as ``email:...`` and ``phone:...``. The token needs the scope ``openid``."""
        try:
            if not self._userinfo:
                document = await self._fetch(f"{self._issuer}/.well-known/openid-configuration", "")
                self._userinfo = str(document["userinfo_endpoint"])
            profile = await self._fetch(self._userinfo, token)
        except urllib.error.HTTPError as error:
            if error.code in (400, 401, 403):
                log.info("Cognito gave no contacts for a sign-in", extra={"error_type": f"HTTP {error.code}"})
                return []
            raise Unavailable("Contacts cannot be checked at the moment") from None
        except (OSError, ValueError, KeyError, TypeError):
            raise Unavailable("Contacts cannot be checked at the moment") from None
        if profile.get("sub") != subject:
            raise Unauthenticated("The access token is not valid")
        # Cognito sends the flags as the strings "true" and "false".
        return [f"{kind}:{profile[field]}" for kind, field in (("email", "email"), ("phone", "phone_number"))
                if profile.get(field) and str(profile.get(f"{field}_verified")).lower() == "true"]
