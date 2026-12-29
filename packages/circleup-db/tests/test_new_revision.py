"""scripts/db/new_revision.py for every service, on a copy of the repository."""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[3]
SERVICES = sorted(p.name for p in (REPO / "services").iterdir() if (p / "src").is_dir())
PROBE = """

class RevisionProbe(Base):
    __tablename__ = "revision_probe"
    id: Mapped[int] = mapped_column(primary_key=True)
"""


@pytest.fixture(scope="module")
def copy(tmp_path_factory) -> Path:
    root = tmp_path_factory.mktemp("repository")
    shutil.copytree(REPO / "scripts/db", root / "scripts/db")
    for source in (*REPO.glob("packages/*/src"), *REPO.glob("services/*/src")):
        shutil.copytree(source, root / source.relative_to(REPO), ignore=shutil.ignore_patterns("__pycache__"))
    return root


def generate(copy: Path, service: str) -> subprocess.CompletedProcess[str]:
    # Without PYTHONPATH: the script itself must find the shared packages, as in new-revision.mjs.
    env = {k: v for k, v in os.environ.items() if k != "PYTHONPATH"}
    return subprocess.run([sys.executable, str(copy / "scripts/db/new_revision.py"), service, "probe"], env=env, cwd=copy,
                          text=True, capture_output=True, timeout=120)


def test_there_are_eight_services():
    assert len(SERVICES) == 8


@pytest.mark.parametrize("service", SERVICES)
def test_a_revision_contains_the_change_and_nothing_else(copy, service):
    source = copy / "services" / service / "src" / service.replace("-", "_")
    before = set((source / "migrations/versions").glob("*.py"))

    unchanged = generate(copy, service)
    assert unchanged.returncode == 1 and "models match the migrations" in unchanged.stderr, unchanged.stderr[-2000:]
    assert set((source / "migrations/versions").glob("*.py")) == before

    models = source / "models.py"
    text = models.read_text(encoding="utf-8")
    models.write_text(text + "\n\nfrom sqlalchemy.orm import Mapped, mapped_column  # noqa: E402\n" + PROBE, encoding="utf-8")
    result = generate(copy, service)
    assert result.returncode == 0, result.stderr[-2000:]
    assert [line.strip() for line in result.stdout.splitlines() if line.startswith("  ")] == ["CreateTable revision_probe"]
    [written] = set((source / "migrations/versions").glob("*.py")) - before
    assert written.name == f"{max(int(p.name[:4]) for p in before) + 1:04d}_probe.py"
    code = written.read_text(encoding="utf-8")
    calls = [line.strip().split("(")[0] for line in code.splitlines() if line.strip().startswith("op.")]
    assert calls == ["op.create_table", "op.drop_table"], code

    if service != SERVICES[0]:
        return  # the rest is the same for every service
    # Removing it again must be reported as a loss.
    models.write_text(text, encoding="utf-8")
    removed = generate(copy, service)
    assert removed.returncode == 0 and "DropTable revision_probe   <-- LOSES DATA" in removed.stdout, removed.stderr[-2000:]
