"""The process wiring: settings, lifetime of the connections, running jobs and configuration errors."""
from __future__ import annotations

import asyncio
import os
import uuid

import pytest

from event_svc import __main__ as main
from event_svc import app, store
from event_svc.models import jobs


@pytest.fixture
def environment(monkeypatch, tmp_path, database, pki):
    password = tmp_path / "password"
    password.write_text(database.app.password)
    for name, value in {
        "CIRCLEUP_SERVICE_NAME": "event-svc", "CIRCLEUP_TLS_DIR": str(pki["event-svc"]),
        "CIRCLEUP_DB_HOST": database.app.host, "CIRCLEUP_DB_NAME": database.app.name, "CIRCLEUP_DB_USER": database.app.user,
        "CIRCLEUP_DB_SCHEMA": "event_svc", "CIRCLEUP_DB_PASSWORD_FILE": str(password),
        "CIRCLEUP_BROKER_HOST": "127.0.0.1", "CIRCLEUP_BROKER_PASSWORD_FILE": str(password),
    }.items():
        monkeypatch.setenv(name, value)
    return monkeypatch


async def test_the_service_starts_without_its_neighbours_and_runs_its_jobs(environment):
    """No broker, Group, Notification or Call: only the database answers."""
    application, key = app.Application(), str(uuid.uuid4())
    async with application.lifespan():
        dependencies = application._dependencies
        async with dependencies.sessions.begin() as session:
            engine = (await session.connection()).sync_connection.engine
            assert engine.url.username == os.environ["CIRCLEUP_DB_USER"]
            assert engine.hide_parameters, "a logged database error would show an event's text"
            await jobs.schedule(session, "start", key, store.now(), {"event_id": key, "start_time": store.now().isoformat()})
        async with asyncio.timeout(30):
            while True:
                async with dependencies.sessions() as session:
                    if (await session.execute(jobs.table.select().where(
                            jobs.table.c.key == key, jobs.table.c.finish_time.is_not(None)))).first():
                        break
                await asyncio.sleep(0.2)
    assert application._dependencies is None


@pytest.mark.parametrize(("name", "message"), [
    ("CIRCLEUP_DB_HOST", "CIRCLEUP_DB_HOST is required"), ("CIRCLEUP_BROKER_HOST", "CIRCLEUP_BROKER_HOST is required")])
def test_bad_settings_stop_the_process_with_one_line(environment, capsys, name, message):
    environment.setenv(name, "")
    with pytest.raises(SystemExit) as info:
        main.main()
    error = capsys.readouterr().err
    assert info.value.code == 2 and message in error and "Traceback" not in error
