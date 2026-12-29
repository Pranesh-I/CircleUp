"""The process wiring: settings, lifetime of the connections, running jobs and configuration errors."""
from __future__ import annotations

import asyncio
import os
import subprocess
import sys
import uuid

import pytest

from media_svc import __main__ as main
from media_svc import app, store
from media_svc.models import jobs


@pytest.fixture
def environment(monkeypatch, tmp_path, database, pki):
    password = tmp_path / "password"
    password.write_text(database.app.password)
    for name, value in {
        "CIRCLEUP_SERVICE_NAME": "media-svc", "CIRCLEUP_TLS_DIR": str(pki["media-svc"]),
        "CIRCLEUP_DB_HOST": database.app.host, "CIRCLEUP_DB_NAME": database.app.name, "CIRCLEUP_DB_USER": database.app.user,
        "CIRCLEUP_DB_SCHEMA": "media_svc", "CIRCLEUP_DB_PASSWORD_FILE": str(password),
        "CIRCLEUP_BROKER_HOST": "127.0.0.1", "CIRCLEUP_BROKER_PASSWORD_FILE": str(password),
        "CIRCLEUP_S3_REGION": "ap-south-1", "CIRCLEUP_S3_BUCKET": "circleup-media",
        "CIRCLEUP_S3_ENDPOINT": "https://127.0.0.1:1", "CIRCLEUP_S3_ACCESS_KEY": "media-svc",
        "CIRCLEUP_S3_SECRET_KEY_FILE": str(password),
    }.items():
        monkeypatch.setenv(name, value)
    return monkeypatch


async def test_the_service_starts_without_its_neighbours_and_runs_its_jobs(environment):
    """No broker, no Group and no storage: only the database answers."""
    application, key = app.Application(), str(uuid.uuid4())
    async with application.lifespan():
        dependencies = application._dependencies
        async with dependencies.sessions.begin() as session:
            engine = (await session.connection()).sync_connection.engine
            assert engine.url.username == os.environ["CIRCLEUP_DB_USER"]
            assert engine.hide_parameters, "a logged database error would show captions"
            await jobs.schedule(session, store.EXPIRE_UPLOAD, key, store.now(), {"upload_id": key})
        async with asyncio.timeout(30):
            while True:
                async with dependencies.sessions() as session:
                    if (await session.execute(jobs.table.select().where(
                            jobs.table.c.key == key, jobs.table.c.finish_time.is_not(None)))).first():
                        break
                await asyncio.sleep(0.2)
    assert application._dependencies is None


@pytest.mark.parametrize(("name", "value", "message"), [
    ("CIRCLEUP_DB_HOST", "", "CIRCLEUP_DB_HOST is required"),
    ("CIRCLEUP_BROKER_HOST", "", "CIRCLEUP_BROKER_HOST is required"),
    ("CIRCLEUP_S3_BUCKET", "", "CIRCLEUP_S3_BUCKET is required"),
    ("CIRCLEUP_UPLOAD_URL_SECONDS", "901", "CIRCLEUP_UPLOAD_URL_SECONDS must be within")])
def test_bad_settings_stop_the_process_with_one_line(environment, capsys, name, value, message):
    environment.setenv(name, value)
    with pytest.raises(SystemExit) as info:
        main.main()
    error = capsys.readouterr().err
    assert info.value.code == 2 and message in error and "Traceback" not in error


def test_the_service_can_be_imported_without_its_extra_libraries():
    """The shared platform tests load every service with the shared libraries only."""
    code = "import sys; sys.modules.update(boto3=None, botocore=None, PIL=None); import media_svc.__main__, media_svc.service"
    subprocess.run([sys.executable, "-c", code], check=True, timeout=60)
