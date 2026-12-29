"""Alembic runner for one service: ``python -m circleup_db.migrate <command>``.

Commands: ``upgrade`` (to head), ``downgrade <revision>``, ``current``, ``check``.
The service comes from CIRCLEUP_SERVICE_NAME and its history lives in
``<package>/migrations``. Run it with the migrator role; the app role has no DDL.
"""
from __future__ import annotations

import argparse
import importlib.util
import logging
import os
import sys
import zlib
from pathlib import Path

from alembic import command, context
from alembic.config import Config
from alembic.script import ScriptDirectory
from alembic.util.exc import CommandError
from sqlalchemy import MetaData, create_engine, pool, text
from sqlalchemy.exc import SQLAlchemyError

from .config import DatabaseConfigurationError, DatabaseSettings

VERSION_TABLE = "alembic_version"


def alembic_config(package: str, settings: DatabaseSettings | None = None) -> Config:
    spec = importlib.util.find_spec(package)
    if spec is None or not spec.submodule_search_locations:
        raise DatabaseConfigurationError(f"service package {package!r} not found")
    config = Config()
    location = Path(next(iter(spec.submodule_search_locations))) / "migrations"
    config.set_main_option("script_location", str(location).replace("%", "%%"))
    config.set_main_option("file_template", "%%(rev)s_%%(slug)s")
    config.attributes["settings"] = settings
    return config


def heads(package: str) -> list[str]:
    return list(ScriptDirectory.from_config(alembic_config(package)).get_heads())


def run_env(metadata: MetaData) -> None:
    """Body of every service's ``migrations/env.py``."""
    settings: DatabaseSettings = context.config.attributes["settings"]
    if metadata.schema != settings.schema:
        raise DatabaseConfigurationError("model schema does not match CIRCLEUP_DB_SCHEMA")
    engine = create_engine(settings.url, poolclass=pool.NullPool)
    try:
        with engine.connect() as connection:
            # One migration run per schema at a time; later runs wait, then find
            # nothing to do. The session lock ends with this connection.
            connection.execute(text("SET lock_timeout = '120s'"))
            connection.execute(text("SELECT pg_advisory_lock(:key)"), {"key": zlib.crc32(settings.schema.encode())})
            # DDL must not queue behind live traffic for long.
            connection.execute(text("SET lock_timeout = '10s'"))
            connection.commit()
            # Alembic reports the connection's default schema as None, which would hide
            # this service's tables from autogenerate and check. Use their real name.
            connection.dialect.default_schema_name = "public"
            context.configure(
                connection=connection,
                target_metadata=metadata,
                version_table=VERSION_TABLE,
                version_table_schema=settings.schema,
                include_schemas=True,
                include_name=lambda name, kind, _: kind != "schema" or name == settings.schema,
                compare_server_default=True,
                transaction_per_migration=True,
            )
            with context.begin_transaction():
                context.run_migrations()
            table = f"{settings.schema}.{VERSION_TABLE}"
            if connection.scalar(text("SELECT to_regclass(:table)"), {"table": table}) is not None:
                # Identifiers were validated by DatabaseSettings.
                connection.execute(text(f"REVOKE INSERT, UPDATE, DELETE ON {table} FROM {settings.app_role}"))
            connection.commit()
    finally:
        engine.dispose()


def upgrade(package: str, settings: DatabaseSettings, revision: str = "head") -> None:
    command.upgrade(alembic_config(package, settings), revision)


def downgrade(package: str, settings: DatabaseSettings, revision: str) -> None:
    command.downgrade(alembic_config(package, settings), revision)


def check(package: str, settings: DatabaseSettings) -> None:
    """Raise if the models and the migrated schema differ."""
    command.check(alembic_config(package, settings))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Run this service's database migrations")
    parser.add_argument("command", choices=["upgrade", "downgrade", "current", "check"])
    parser.add_argument("revision", nargs="?")
    args = parser.parse_args(argv)
    if args.command == "downgrade" and not args.revision:
        parser.error("downgrade needs an explicit revision")
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s %(message)s", stream=sys.stdout)
    package = os.environ.get("CIRCLEUP_SERVICE_NAME", "").replace("-", "_")
    try:
        settings = DatabaseSettings.from_env()
        if package != settings.schema:
            raise DatabaseConfigurationError("CIRCLEUP_SERVICE_NAME does not own CIRCLEUP_DB_SCHEMA")
        if args.command == "current":
            command.current(alembic_config(package, settings))
        elif args.command == "check":
            check(package, settings)
        elif args.command == "downgrade":
            downgrade(package, settings, args.revision)
        else:
            upgrade(package, settings, args.revision or "head")
    except DatabaseConfigurationError as exc:
        print(f"configuration error: {exc}", file=sys.stderr)
        return 2
    except (CommandError, SQLAlchemyError) as exc:
        print(f"migration failed: {exc}", file=sys.stderr)
        return 1
    print(f"PASS: {package}: {args.command} completed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
