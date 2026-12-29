"""The process wiring: settings, lifetime of the connections and configuration errors."""
from __future__ import annotations

import os

import pytest

from group_svc import __main__ as main
from group_svc import app
from group_svc.invitations import Limits


@pytest.fixture
def environment(monkeypatch, tmp_path, database, pki):
    password = tmp_path / "password"
    password.write_text(database.app.password)
    for name, value in {
        "CIRCLEUP_SERVICE_NAME": "group-svc", "CIRCLEUP_TLS_DIR": str(pki["group-svc"]),
        "CIRCLEUP_DB_HOST": database.app.host, "CIRCLEUP_DB_NAME": database.app.name, "CIRCLEUP_DB_USER": database.app.user,
        "CIRCLEUP_BROKER_HOST": "127.0.0.1", "CIRCLEUP_BROKER_PASSWORD_FILE": str(password),
        "CIRCLEUP_DB_SCHEMA": "group_svc", "CIRCLEUP_DB_PASSWORD_FILE": str(password),
    }.items():
        monkeypatch.setenv(name, value)
    return monkeypatch


async def test_lifespan_connects_the_service_to_its_database(environment):
    environment.setenv("CIRCLEUP_GROUP_INVITATION_HOURS", "24")
    environment.setenv("CIRCLEUP_GROUP_INVITATIONS_PER_GROUP", "12")
    application = app.Application()
    async with application.lifespan():
        dependencies = application._dependencies
        assert dependencies.invitation_lifetime.days == 1
        assert dependencies.invitation_limits == Limits(per_person=40, per_group=12)
        async with dependencies.sessions() as session:
            engine = (await session.connection()).sync_connection.engine
            assert engine.url.username == os.environ["CIRCLEUP_DB_USER"]
            assert engine.hide_parameters, "a logged database error would show contact references"
            effective = await dependencies.rules.effective(session, "IN", None)
        rules = effective.rules
        assert (rules.group_minimum_size, rules.group_maximum_size, effective.join_ages) == (2, 20, (18, None))
    assert application._dependencies is None


@pytest.mark.parametrize(("name", "value", "message"), [
    ("CIRCLEUP_DB_HOST", "", "CIRCLEUP_DB_HOST is required"),
    ("CIRCLEUP_BROKER_HOST", "", "CIRCLEUP_BROKER_HOST is required"),
    ("CIRCLEUP_GROUP_INVITATION_HOURS", "never", "CIRCLEUP_GROUP_INVITATION_HOURS must be"),
    ("CIRCLEUP_GROUP_INVITATIONS_PER_PERSON", "0", "CIRCLEUP_GROUP_INVITATIONS_PER_PERSON must be")])
def test_bad_settings_stop_the_process_with_one_line(environment, capsys, name, value, message):
    environment.setenv(name, value)
    with pytest.raises(SystemExit) as info:
        main.main()
    error = capsys.readouterr().err
    assert info.value.code == 2 and message in error and "Traceback" not in error
