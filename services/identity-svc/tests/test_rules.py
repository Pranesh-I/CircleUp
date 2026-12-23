"""CU-027, CU-030: ages and input rules without a database."""
from __future__ import annotations

import datetime as dt

import pytest

from circleup_grpc import ConfigurationError, InvalidArgument
from identity_svc import rules
from identity_svc.config import IdentitySettings

D = dt.date


@pytest.mark.parametrize(("born", "today", "age"), [
    (D(2008, 12, 24), D(2026, 12, 23), 17), (D(2008, 12, 23), D(2026, 12, 23), 18), (D(2008, 12, 22), D(2026, 12, 23), 18),
    (D(2008, 2, 29), D(2026, 2, 28), 17), (D(2008, 2, 29), D(2026, 3, 1), 18), (D(2008, 2, 29), D(2028, 2, 28), 19),
    (D(2008, 2, 29), D(2028, 2, 29), 20), (D(2008, 1, 1), D(2025, 12, 31), 17)])
def test_completed_years(born, today, age):
    assert rules.completed_years(born, today) == age


@pytest.mark.parametrize(("minimum", "maximum", "allowed"), [
    (None, None, True), (36, None, True), (37, None, False), (None, 36, True), (None, 35, False), (36, 36, True),
    (40, 30, False)])
def test_range_is_inclusive(minimum, maximum, allowed):
    assert rules.age_allowed(D(1990, 1, 1), D(2026, 12, 23), minimum, maximum) is allowed
    assert not rules.age_allowed(None, D(2026, 12, 23), minimum, maximum)


@pytest.mark.parametrize("text", ["", "1990-1-1", "19900101", "1990-02-30", "2026-12-24", "1880-01-01", "1990-01-01T00:00"])
def test_bad_birth_dates(text):
    with pytest.raises(InvalidArgument):
        rules.birth_date(text, D(2026, 12, 23))


@pytest.mark.parametrize("text", ["", "  ", "x" * 101, "a\nb", "a\u202eb", "a\x00"])
def test_bad_names(text):
    with pytest.raises(InvalidArgument):
        rules.label(text, "name")


def test_names_are_trimmed_and_composed():
    assert rules.label(" Zoe\u0301 ", "name") == "Zo\u00e9"


@pytest.mark.parametrize(("kind", "given", "stored"), [
    ("EMAIL", " Ann@Example.COM ", "ann@example.com"), ("PHONE", "+911234567890", "+911234567890"),
    ("EMAIL", "ann", None), ("EMAIL", "a b@example.com", None), ("EMAIL", "ann@localhost", None), ("PHONE", "1234567890", None)])
def test_addresses(kind, given, stored):
    if stored:
        assert rules.address(kind, given) == stored
        return
    with pytest.raises(InvalidArgument):
        rules.address(kind, given)


def test_masks_hide_the_address():
    assert rules.masked("EMAIL", "ann@example.com") == "a***@example.com"
    assert rules.masked("PHONE", "+911234567890") == "+91***90"


@pytest.mark.parametrize("token", ["x", "e30=", "WzEsMl0=", "WyIyMDI2LTAxLTAxIiwieCJd"])
def test_bad_page_tokens(token):
    with pytest.raises(InvalidArgument):
        rules.page_start(token)


def test_settings():
    issuer = "https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_abc"
    settings = IdentitySettings.from_env({"COGNITO_ISSUER": issuer + "/",
                                          "COGNITO_MOBILE_CLIENT_ID": "m1", "COGNITO_WEB_CLIENT_ID": ""})
    assert (settings.issuer, settings.client_ids) == (issuer, {"m1"})
    assert not IdentitySettings.from_env({}).issuer
    for bad in ({"COGNITO_ISSUER": issuer}, {"COGNITO_ISSUER": "http://evil.example", "COGNITO_WEB_CLIENT_ID": "w"},
                {"CIRCLEUP_CONTACT_CODE_MINUTES": "x"}, {"CIRCLEUP_CONTACT_CODE_MINUTES": "-1"}):
        with pytest.raises(ConfigurationError):
            IdentitySettings.from_env(bad)
