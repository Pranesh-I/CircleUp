"""CU-015: every service's migration history, privileges and test isolation."""
from __future__ import annotations

import asyncio
import importlib
import json
import secrets
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest
from sqlalchemy import Column, Integer, create_engine, pool, text
from sqlalchemy.exc import ProgrammingError

from circleup_db import migrate, testing
from circleup_db.config import DatabaseConfigurationError, DatabaseSettings
from circleup_db.testing import admin_url, disposable_database

REPO = Path(__file__).resolve().parents[3]
REGISTRY = json.loads((REPO / "infra/postgres/service-databases.json").read_text())["services"]
PACKAGES = [e["schema"] for e in REGISTRY]
DATABASES = [e["database"] for e in REGISTRY]


def query(settings: DatabaseSettings, sql: str):
    engine = create_engine(settings.url, poolclass=pool.NullPool)
    with engine.begin() as connection:
        result = connection.execute(text(sql))
        return result.scalars().all() if result.returns_rows else None


@pytest.mark.parametrize("package", PACKAGES)
def test_history_is_linear_reversible_and_matches_models(package):
    assert importlib.import_module(f"{package}.models").Base.metadata.schema == package
    head = migrate.heads(package)
    assert len(head) == 1, "merge or rebase the migrations so there is one head"
    with disposable_database(package, admin_url()) as db:
        migrate.upgrade(package, db.migrator)
        migrate.upgrade(package, db.migrator)  # repeatable
        migrate.check(package, db.migrator)  # models == schema
        assert query(db.app, f"SELECT version_num FROM {package}.alembic_version") == head
        migrate.downgrade(package, db.migrator, "base")
        assert query(db.migrator, f"SELECT version_num FROM {package}.alembic_version") == []
        migrate.upgrade(package, db.migrator)
        assert query(db.migrator, f"SELECT version_num FROM {package}.alembic_version") == head


def test_app_role_cannot_change_the_version_or_run_ddl():
    with disposable_database("group_svc", admin_url()) as db:
        migrate.upgrade("group_svc", db.migrator)
        for sql in ("UPDATE alembic_version SET version_num = 'x'", "DELETE FROM alembic_version",
                    "INSERT INTO alembic_version VALUES ('x')", "CREATE TABLE t (id int)"):
            with pytest.raises(ProgrammingError, match="permission denied"):
                query(db.app, sql)


def test_concurrent_upgrades_are_serialized():
    with disposable_database("group_svc", admin_url()) as db, ThreadPoolExecutor(4) as threads:
        # Separate processes, because Alembic's context is process-global.
        import os
        import subprocess
        import sys

        def job(_):
            code = ("import sys,json;from circleup_db import migrate,DatabaseSettings;"
                    "migrate.upgrade('group_svc', DatabaseSettings(**json.load(sys.stdin)))")
            values = {k: getattr(db.migrator, k) for k in DatabaseSettings.__dataclass_fields__}
            return subprocess.run([sys.executable, "-c", code], input=json.dumps(values), text=True,
                                  capture_output=True, env=dict(os.environ))

        results = list(threads.map(job, range(4)))
        assert [r.returncode for r in results] == [0] * 4, results[0].stderr[-800:]
        assert query(db.app, "SELECT count(*) FROM alembic_version") == [1]


def test_model_without_migration_is_detected():
    base = importlib.import_module("event_svc.models").Base
    table = type("Unmigrated", (base,), {"__tablename__": "unmigrated", "id": Column(Integer, primary_key=True)}).__table__
    try:
        with disposable_database("event_svc", admin_url()) as db:
            migrate.upgrade("event_svc", db.migrator)
            with pytest.raises(Exception, match="New upgrade operations detected"):
                migrate.check("event_svc", db.migrator)
    finally:
        base.metadata.remove(table)


def test_schema_change_without_a_model_is_detected():
    with disposable_database("event_svc", admin_url()) as db:
        migrate.upgrade("event_svc", db.migrator)
        query(db.migrator, "ALTER TABLE outbox ADD COLUMN stray int")
        with pytest.raises(Exception, match="remove_column.*stray"):
            migrate.check("event_svc", db.migrator)


def test_databases_are_isolated_and_removed():
    url = admin_url()
    with disposable_database("group_svc", url) as one, disposable_database("group_svc", url) as two:
        assert one.app.name != two.app.name
        foreign = DatabaseSettings(host=two.app.host, port=two.app.port, name=two.app.name, user=one.app.user,
                                   schema="group_svc", password=one.app.password)
        with pytest.raises(Exception, match="permission denied for database"):
            query(foreign, "SELECT 1")
        names = (one.app.name, two.app.name)
    engine = create_engine(url.replace("postgresql://", "postgresql+psycopg://"), poolclass=pool.NullPool)
    with engine.connect() as connection:
        assert connection.scalar(text("SELECT count(*) FROM pg_database WHERE datname = ANY(:n)"), {"n": list(names)}) == 0
        assert connection.scalar(text("SELECT count(*) FROM pg_roles WHERE rolname LIKE :n"), {"n": f"{names[0]}%"}) == 0


def test_harness_refuses_a_server_with_service_databases(monkeypatch):
    # Other suites use this server at the same time, so the planted name must not match their check.
    url, planted = admin_url(), f"cu_refused_{secrets.token_hex(6)}"
    engine = create_engine(url.replace("postgresql://", "postgresql+psycopg://"), poolclass=pool.NullPool,
                           isolation_level="AUTOCOMMIT")
    with engine.connect() as connection:
        for name in DATABASES:
            assert connection.scalar(text("SELECT :n LIKE :p"), {"n": name, "p": testing.SERVICE_DATABASES}), name
        connection.execute(text(f"CREATE DATABASE {planted}"))
        try:
            monkeypatch.setattr(testing, "SERVICE_DATABASES", planted)
            with pytest.raises(RuntimeError, match="disposable"), disposable_database("group_svc", url):
                pass
        finally:
            connection.execute(text(f"DROP DATABASE {planted}"))


FIXTURE_SUITE = '''
import pytest
from sqlalchemy import text
pytest_plugins = ["circleup_db.testing"]

@pytest.fixture(scope="session", autouse=True)
def table(database):
    from sqlalchemy import create_engine
    with create_engine(database.migrator.url).begin() as c:
        c.execute(text("CREATE TABLE item (id int)"))

@pytest.mark.parametrize("n", [1, 2])
async def test_rolled_back_even_after_commit(db_session, n):
    assert await db_session.scalar(text("SELECT count(*) FROM item")) == 0
    await db_session.execute(text("INSERT INTO item VALUES (1)"))
    await db_session.commit()
    assert await db_session.scalar(text("SELECT count(*) FROM item")) == 1
'''


async def test_fixtures_roll_back_committed_work(tmp_path):
    import sys

    admin_url()
    suite = tmp_path / "group-svc"
    suite.mkdir()
    (suite / "test_inner.py").write_text(FIXTURE_SUITE)
    process = await asyncio.create_subprocess_exec(
        sys.executable, "-m", "pytest", "-c", str(REPO / "pyproject.toml"), "--rootdir", str(suite),
        "-p", "no:cacheprovider", "-q", str(suite), stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT)
    output = (await process.communicate())[0].decode()
    assert process.returncode == 0 and "2 passed" in output, output


def test_settings_validate_and_hide_the_password(tmp_path):
    secret = tmp_path / "pw"
    secret.write_text("hunter2\n")
    env = {"CIRCLEUP_DB_HOST": "postgres", "CIRCLEUP_DB_NAME": "group_db", "CIRCLEUP_DB_USER": "group_svc_app",
           "CIRCLEUP_DB_SCHEMA": "group_svc", "CIRCLEUP_DB_PASSWORD_FILE": str(secret)}
    settings = DatabaseSettings.from_env(env)
    assert settings.password == "hunter2" and "hunter2" not in repr(settings) and "hunter2" not in str(settings.url)
    assert settings.app_role == "group_svc_app"
    for change, message in (({"CIRCLEUP_DB_HOST": ""}, "HOST is required"), ({"CIRCLEUP_DB_PORT": "x"}, "integer"),
                            ({"CIRCLEUP_DB_SCHEMA": "a;b"}, "identifier"), ({"CIRCLEUP_DB_SSLMODE": "allow"}, "SSLMODE"),
                            ({"CIRCLEUP_DB_PASSWORD_FILE": str(tmp_path / "none")}, "not readable")):
        with pytest.raises(DatabaseConfigurationError, match=message):
            DatabaseSettings.from_env({**env, **change})
