"""Group and Identity databases with their event tables."""
from __future__ import annotations

import sys
from pathlib import Path

import pytest
from sqlalchemy import pool
from sqlalchemy.ext.asyncio import create_async_engine

from circleup_db import migrate, session_factory
from circleup_db.testing import admin_url, disposable_database

sys.path[:0] = [str(p) for p in (Path(__file__).resolve().parents[3] / "services").glob("*/src")]


def service(package):
    @pytest.fixture(name=package.removesuffix("_svc"))
    async def sessions():
        with disposable_database(package, admin_url()) as database:
            migrate.upgrade(package, database.migrator)
            engine = create_async_engine(database.app.url, poolclass=pool.NullPool)
            yield session_factory(engine)
            await engine.dispose()

    return sessions


identity, group = service("identity_svc"), service("group_svc")
