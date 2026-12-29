"""Pytest plugin: a disposable, migrated database per test session.

Enable it in a service's ``tests/conftest.py``::

    pytest_plugins = ["circleup_db.testing"]

``db_session`` gives each test a session as the app role inside a transaction
that is always rolled back, even if the code under test commits. The database
and its roles have random names, so parallel sessions and checkouts are
isolated from each other. The privileges mirror provision-databases.mjs.

The server comes from CIRCLEUP_TEST_DB_URL, which ``node scripts/test/run.mjs``
sets. A server that hosts real CircleUp databases is refused.
"""
from __future__ import annotations

import os
import secrets
from collections.abc import AsyncIterator, Iterator
from contextlib import contextmanager
from dataclasses import dataclass

import pytest
from sqlalchemy import create_engine as create_sync_engine
from sqlalchemy import make_url, pool, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, create_async_engine

from . import migrate
from .config import DatabaseSettings

URL_VARIABLE = "CIRCLEUP_TEST_DB_URL"
#: LIKE pattern of real service databases. A server that has one is refused.
SERVICE_DATABASES = r"%\_db"


@dataclass(frozen=True)
class TestDatabase:
    __test__ = False
    package: str
    app: DatabaseSettings
    migrator: DatabaseSettings


@contextmanager
def disposable_database(package: str, admin_url: str) -> Iterator[TestDatabase]:
    """Create a randomly named database for ``package`` and drop it afterwards."""
    url = make_url(admin_url).set(drivername="postgresql+psycopg")
    name = f"cu_test_{secrets.token_hex(6)}"
    password = secrets.token_hex(16)
    app, migrator = f"{name}_app", f"{name}_migrator"
    server = create_sync_engine(url, poolclass=pool.NullPool, isolation_level="AUTOCOMMIT")
    with server.connect() as admin:
        if admin.scalar(text("SELECT count(*) FROM pg_database WHERE datname LIKE :p"), {"p": SERVICE_DATABASES}):
            raise RuntimeError(f"{URL_VARIABLE} points at a server with service databases; use a disposable one")
        try:
            for role in (app, migrator):
                admin.execute(text(f"CREATE ROLE {role} LOGIN NOINHERIT PASSWORD '{password}'"))
            admin.execute(text(f"CREATE DATABASE {name} TEMPLATE template0"))
            admin.execute(text(f"REVOKE ALL ON DATABASE {name} FROM PUBLIC"))
            admin.execute(text(f"GRANT CONNECT ON DATABASE {name} TO {app}, {migrator}"))
            owned = create_sync_engine(url.set(database=name), poolclass=pool.NullPool, isolation_level="AUTOCOMMIT")
            defaults = f"ALTER DEFAULT PRIVILEGES FOR ROLE {migrator}"
            with owned.connect() as connection:
                for statement in (
                    "REVOKE ALL ON SCHEMA public FROM PUBLIC",
                    f"CREATE SCHEMA {package} AUTHORIZATION {migrator}",
                    f"GRANT USAGE ON SCHEMA {package} TO {app}",
                    f"{defaults} IN SCHEMA {package} GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO {app}",
                    f"{defaults} IN SCHEMA {package} GRANT USAGE, SELECT ON SEQUENCES TO {app}",
                    f"{defaults} REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC",
                    f"{defaults} IN SCHEMA {package} GRANT EXECUTE ON FUNCTIONS TO {app}",
                    f"ALTER ROLE {app} IN DATABASE {name} SET search_path = {package}",
                    f"ALTER ROLE {migrator} IN DATABASE {name} SET search_path = {package}",
                ):
                    connection.execute(text(statement))

            def settings(role: str) -> DatabaseSettings:
                return DatabaseSettings(host=url.host or "localhost", port=url.port or 5432, name=name, user=role,
                                        schema=package, password=password, app_role=app)

            yield TestDatabase(package, settings(app), settings(migrator))
        finally:
            # Only the names generated above are ever dropped.
            admin.execute(text(f"DROP DATABASE IF EXISTS {name} WITH (FORCE)"))
            admin.execute(text(f"DROP ROLE IF EXISTS {app}, {migrator}"))


def admin_url() -> str:
    url = os.environ.get(URL_VARIABLE)
    if not url:
        message = f"{URL_VARIABLE} is not set; run node scripts/test/run.mjs"
        if os.environ.get("CI"):
            pytest.fail(message)
        pytest.skip(message)
    return url


@pytest.fixture(scope="session")
def database(request: pytest.FixtureRequest) -> Iterator[TestDatabase]:
    """The service's database at head; the service is the tested folder."""
    package = request.config.rootpath.name.replace("-", "_")
    with disposable_database(package, admin_url()) as created:
        migrate.upgrade(package, created.migrator)
        yield created


@pytest.fixture
async def db_engine(database: TestDatabase) -> AsyncIterator[AsyncEngine]:
    """App-role engine for tests that need several real connections.

    Data committed through it is visible to later tests; prefer ``db_session``.
    """
    engine = create_async_engine(database.app.url, poolclass=pool.NullPool)
    yield engine
    await engine.dispose()


@pytest.fixture
async def db_session(db_engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    async with db_engine.connect() as connection:
        transaction = await connection.begin()
        async with AsyncSession(connection, expire_on_commit=False,
                                join_transaction_mode="create_savepoint") as session:
            yield session
        await transaction.rollback()
