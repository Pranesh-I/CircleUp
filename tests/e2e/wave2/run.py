"""Runs these tests inside the test container, with the locked extras of Location and Media. See run.mjs."""
import os
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "scripts/test"))
from run_targets import extra_dependencies, source_paths  # noqa: E402

with tempfile.TemporaryDirectory() as extras:
    for service in ("services/location-svc", "services/media-svc"):
        extra_dependencies(service, extras)
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONPATH=os.pathsep.join([*source_paths(), extras]))
    raise SystemExit(subprocess.run(
        [sys.executable, "-m", "pytest", "-c", str(ROOT / "pyproject.toml"), "--rootdir", str(HERE),
         "-p", "no:cacheprovider", *sys.argv[1:], "."], cwd=HERE, env=env).returncode)
