"""CU-023, CU-030: which access tokens are accepted."""
from __future__ import annotations

import time

import pytest
from conftest import CLIENT, ISSUER, KEY, OTHER_KEY, Cognito, access_token, jwk

from circleup_grpc import Unauthenticated, Unavailable
from identity_svc.cognito import KEYS_LIFETIME_SECONDS, KEYS_RETRY_SECONDS, CognitoTokens
from identity_svc.config import IdentitySettings


@pytest.fixture
def cognito():
    return Cognito()


@pytest.fixture
def clock():
    return [1000.0]


@pytest.fixture
def tokens(cognito, clock):
    return CognitoTokens(IdentitySettings(ISSUER, frozenset({CLIENT})), fetch=cognito.fetch, clock=lambda: clock[0])


async def test_valid_token(tokens, cognito):
    signed_in = int(time.time()) - 900
    result = await tokens.verify(access_token("s9", auth_time=signed_in))
    assert result.subject == "s9" and result.time.timestamp() == signed_in
    await tokens.verify(access_token())
    assert len(cognito.calls) == 1, "keys are cached"


NOW = int(time.time())


@pytest.mark.parametrize("token", [
    access_token(exp=NOW - 60), access_token(iat=NOW + 3600), access_token(iss=ISSUER + "x"), access_token(client_id="other"),
    access_token(token_use="id"), access_token(token_use="id", aud=CLIENT), access_token(sub=""),
    *(access_token(**{claim: None}) for claim in ("exp", "iat", "iss", "sub", "auth_time", "client_id", "token_use")),
    access_token(auth_time="x"), access_token(key=OTHER_KEY), access_token(kid="unknown"),
    access_token(key="", algorithm="none"), access_token(key="k" * 32, algorithm="HS256"),
    access_token()[:-4] + "AAAA", "", "x", "a.b.c",
], ids=["expired", "future", "issuer", "client", "id-token", "id-token-aud", "empty-sub", "no-exp", "no-iat", "no-iss", "no-sub",
        "no-auth-time", "no-client", "no-use", "bad-auth-time", "wrong-key", "unknown-key", "alg-none", "alg-hs256", "tampered",
        "empty", "garbage", "garbage-parts"])
async def test_refused_tokens(tokens, token):
    with pytest.raises(Unauthenticated):
        await tokens.verify(token)


async def test_changed_payload_is_refused(tokens):
    header, _, signature = access_token("s1").split(".")
    with pytest.raises(Unauthenticated):
        await tokens.verify(f"{header}.{access_token('victim').split('.')[1]}.{signature}")


async def test_key_rotation_and_a_flood_of_unknown_keys(tokens, cognito, clock):
    await tokens.verify(access_token())
    cognito.keys = [jwk(OTHER_KEY, "k2")]
    for _ in range(3):
        with pytest.raises(Unauthenticated):
            await tokens.verify(access_token(key=OTHER_KEY, kid="k2"))
    assert len(cognito.calls) == 1, "unknown keys cannot cause a request each"
    clock[0] += KEYS_RETRY_SECONDS
    await tokens.verify(access_token(key=OTHER_KEY, kid="k2"))
    with pytest.raises(Unauthenticated):
        await tokens.verify(access_token(key=KEY))


async def test_cognito_outage(tokens, cognito, clock):
    cognito.down = True
    with pytest.raises(Unavailable):
        await tokens.verify(access_token())
    cognito.down = False
    await tokens.verify(access_token())
    cognito.down = True
    clock[0] += KEYS_LIFETIME_SECONDS + 1
    await tokens.verify(access_token())  # known keys stay usable


async def test_nothing_is_accepted_without_configuration():
    with pytest.raises(Unauthenticated):
        await CognitoTokens(IdentitySettings()).verify(access_token())


@pytest.mark.parametrize(("profile", "expected"), [
    ({"email": "a@example.com", "email_verified": "true"}, ["email:a@example.com"]),
    ({"email": "a@example.com", "email_verified": "false"}, []), ({"email": "a@example.com"}, []),
    ({"email": "a@example.com", "email_verified": True, "phone_number": "+911234567890", "phone_number_verified": "true"},
     ["email:a@example.com", "phone:+911234567890"])])
async def test_only_verified_contacts_count(tokens, cognito, profile, expected):
    cognito.users["s1"] = profile
    assert await tokens.verified_contacts(access_token(), "s1") == expected


async def test_contacts_of_another_subject_are_refused(tokens, cognito):
    with pytest.raises(Unauthenticated):
        await tokens.verified_contacts(access_token("s1"), "s2")
    cognito.down = True
    with pytest.raises(Unavailable):
        await tokens.verified_contacts(access_token("s1"), "s1")


async def test_only_https_is_fetched():
    from identity_svc.cognito import fetch_json
    with pytest.raises(ValueError, match="https"):
        await fetch_json("file:///etc/passwd")


