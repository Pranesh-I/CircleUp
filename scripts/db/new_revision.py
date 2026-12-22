"""Container half of new-revision.mjs: autogenerate one service's next revision."""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SERVICE, MESSAGE = sys.argv[1:3]
sys.dont_write_bytecode = True
sys.path[:0] = [str(ROOT / "packages/circleup-db/src"), str(ROOT / "services" / SERVICE / "src")]

from alembic import command  # noqa: E402

from circleup_db import migrate, testing  # noqa: E402

package = SERVICE.replace("-", "_")
numbers = [int(p.name[:4]) for p in (ROOT / f"services/{SERVICE}/src/{package}/migrations/versions").glob("[0-9]*_*.py")]
with testing.disposable_database(package, testing.admin_url()) as database:
    migrate.upgrade(package, database.migrator)
    command.revision(migrate.alembic_config(package, database.migrator), MESSAGE, autogenerate=True,
                     rev_id=f"{max(numbers) + 1:04d}")
