"""CU-053: a service that must verify the database server cannot start without the CA certificate."""
from __future__ import annotations

import pytest

from circleup_db.config import DatabaseConfigurationError, DatabaseSettings


@pytest.fixture
def env(tmp_path):
    (tmp_path / "password").write_text("synthetic")
    (tmp_path / "ca.crt").write_text("synthetic")
    return {"CIRCLEUP_DB_HOST": "postgres", "CIRCLEUP_DB_NAME": "group_db", "CIRCLEUP_DB_USER": "group_svc_app",
            "CIRCLEUP_DB_SCHEMA": "group_svc", "CIRCLEUP_DB_PASSWORD_FILE": str(tmp_path / "password"),
            "CIRCLEUP_DB_SSLMODE": "verify-full", "CIRCLEUP_DB_CA_FILE": str(tmp_path / "ca.crt")}


def test_the_ca_reaches_the_driver(env):
    assert DatabaseSettings.from_env(env).url.query == {
        "sslmode": "verify-full", "connect_timeout": "5", "sslrootcert": env["CIRCLEUP_DB_CA_FILE"]}


def test_without_a_ca_the_driver_gets_no_ca(env):
    del env["CIRCLEUP_DB_SSLMODE"], env["CIRCLEUP_DB_CA_FILE"]
    assert DatabaseSettings.from_env(env).url.query == {"sslmode": "prefer", "connect_timeout": "5"}


@pytest.mark.parametrize("mode", ["verify-ca", "verify-full"])
def test_verification_needs_the_ca(env, mode):
    with pytest.raises(DatabaseConfigurationError, match="CIRCLEUP_DB_CA_FILE is required"):
        DatabaseSettings.from_env({**env, "CIRCLEUP_DB_SSLMODE": mode, "CIRCLEUP_DB_CA_FILE": ""})


def test_a_missing_ca_file_stops_the_start(env):
    with pytest.raises(DatabaseConfigurationError, match="CA file is not readable"):
        DatabaseSettings.from_env({**env, "CIRCLEUP_DB_CA_FILE": "/nowhere"})
