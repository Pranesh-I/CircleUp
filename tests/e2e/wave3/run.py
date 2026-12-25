"""Runs these tests inside the test container, with the locked extras of the services that have some. See run.mjs.

The sources are copied into the container first. Media starts a new Python process for every photo, and through the mount
of a Windows computer that takes longer than Media allows.
"""
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
PARTS = ("packages", "services", "gateway/src", "infra", "proto", "scripts", "tests")

with tempfile.TemporaryDirectory() as folder:
    copy, extras = Path(folder) / "repo", Path(folder) / "extras"
    for part in PARTS:
        shutil.copytree(ROOT / part, copy / part, ignore=shutil.ignore_patterns("node_modules", "__pycache__", "secrets"))
    shutil.copy(ROOT / "pyproject.toml", copy)
    sys.path.insert(0, str(copy / "scripts/test"))
    from run_targets import extra_dependencies, source_paths

    for service in ("services/location-svc", "services/media-svc", "services/call-svc"):
        extra_dependencies(service, str(extras))
    here = copy / "tests/e2e/wave3"
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONPATH=os.pathsep.join([*source_paths(), str(extras)]))
    raise SystemExit(subprocess.run(
        [sys.executable, "-m", "pytest", "-c", str(copy / "pyproject.toml"), "--rootdir", str(here),
         "-p", "no:cacheprovider", *sys.argv[1:], "."], cwd=here, env=env).returncode)
