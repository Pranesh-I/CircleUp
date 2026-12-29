"""Container half of new-revision.mjs: autogenerate one service's next revision and list what it does."""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SERVICE, MESSAGE = sys.argv[1:3]
sys.dont_write_bytecode = True
# Models use several shared packages, so load all of them.
sys.path[:0] = [str(p) for p in (*sorted(ROOT.glob("packages/*/src")), ROOT / "services" / SERVICE / "src")]

from alembic import command  # noqa: E402

from circleup_db import migrate, testing  # noqa: E402

package = SERVICE.replace("-", "_")
numbers = [int(p.name[:4]) for p in (ROOT / f"services/{SERVICE}/src/{package}/migrations/versions").glob("[0-9]*_*.py")]
changes: list[str] = []


def flat(operations):
    for operation in operations:
        if hasattr(operation, "ops"):
            yield from flat(operation.ops)
        else:
            yield operation


def review(_context, _revision, directives) -> None:
    """Write no file without a change, and name every change for the review."""
    for operation in flat(directives[0].upgrade_ops.ops):
        kind = type(operation).__name__.removesuffix("Op")
        table = getattr(operation, "table_name", "")
        column = getattr(operation, "column", None)  # AddColumn has the column itself, the others only its name
        parts = [table, column.name if column is not None else None,
                 *(getattr(operation, a, None) for a in ("column_name", "constraint_name", "index_name"))]
        changes.append(f"{kind} {'.'.join(str(p) for p in parts if p)}")
    if not changes:
        directives.clear()


with testing.disposable_database(package, testing.admin_url()) as database:
    migrate.upgrade(package, database.migrator)
    command.revision(migrate.alembic_config(package, database.migrator), MESSAGE, autogenerate=True,
                     rev_id=f"{max(numbers) + 1:04d}", process_revision_directives=review)
if not changes:
    sys.exit("No revision written: the models match the migrations.")
print("\nReview every change before you commit. It must be one you made in models.py:")
for change in changes:
    print(f"  {change}{'   <-- LOSES DATA' if change.startswith(('DropTable', 'DropColumn')) else ''}")
