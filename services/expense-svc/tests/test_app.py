"""The process wiring: settings, lifetime of the connections and configuration errors."""
from __future__ import annotations

import os

import pytest
from sqlalchemy import text

from expense_svc import __main__ as main
from expense_svc import app


@pytest.fixture
def environment(monkeypatch, tmp_path, database, pki):
    password = tmp_path / "password"
    password.write_text(database.app.password)
    for name, value in {
        "CIRCLEUP_SERVICE_NAME": "expense-svc", "CIRCLEUP_TLS_DIR": str(pki["expense-svc"]),
        "CIRCLEUP_DB_HOST": database.app.host, "CIRCLEUP_DB_NAME": database.app.name, "CIRCLEUP_DB_USER": database.app.user,
        "CIRCLEUP_DB_SCHEMA": "expense_svc", "CIRCLEUP_DB_PASSWORD_FILE": str(password),
        "CIRCLEUP_BROKER_HOST": "127.0.0.1", "CIRCLEUP_BROKER_PASSWORD_FILE": str(password),
    }.items():
        monkeypatch.setenv(name, value)
    return monkeypatch


async def test_the_service_starts_without_its_neighbours(environment):
    application = app.Application()
    async with application.lifespan():
        async with application._dependencies.sessions() as session:
            engine = (await session.connection()).sync_connection.engine
            assert await session.scalar(text("SELECT current_user")) == os.environ["CIRCLEUP_DB_USER"]
            assert engine.hide_parameters, "a logged database error would show descriptions"
    assert application._dependencies is None


def test_bad_settings_stop_the_process_with_one_line(environment, capsys):
    environment.setenv("CIRCLEUP_DB_HOST", "")
    with pytest.raises(SystemExit) as info:
        main.main()
    error = capsys.readouterr().err
    assert info.value.code == 2 and "CIRCLEUP_DB_HOST is required" in error and "Traceback" not in error
