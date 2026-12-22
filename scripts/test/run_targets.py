"""Run each Python test target in its own process, several at a time.

A target is any folder with a ``tests`` directory under packages/, services/ or
gateway/, plus tests/contract. New targets are found automatically, so a track
never edits this file. Separate processes keep targets independent.

Usage: python scripts/test/run_targets.py [target ...] [-- pytest args]
"""
from __future__ import annotations

import os
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WORKERS = int(os.environ.get("CIRCLEUP_TEST_WORKERS", "4"))


def source_paths() -> list[str]:
    roots = [*ROOT.glob("packages/*/src"), *ROOT.glob("services/*/src"), ROOT / "gateway/src"]
    return [str(p) for p in sorted(roots) if p.is_dir()]


def discover() -> list[str]:
    folders = [*ROOT.glob("packages/*/tests"), *ROOT.glob("services/*/tests"), ROOT / "gateway/tests"]
    found = [p.parent for p in folders if any(p.glob("test_*.py"))]
    if any((ROOT / "tests/contract").glob("test_*.py")):
        found.append(ROOT / "tests/contract")
    return [p.relative_to(ROOT).as_posix() for p in sorted(found)]


def extra_dependencies(target: str, into: str) -> list[str]:
    """Install a service's own locked extras, exactly as its image does."""
    lock = ROOT / target / "requirements.lock.txt"
    if not target.startswith("services/") or "==" not in lock.read_text(encoding="utf-8"):
        return []
    subprocess.run(
        [sys.executable, "-m", "pip", "install", "--quiet", "--disable-pip-version-check", "--no-cache-dir",
         "--only-binary=:all:", "--require-hashes", "--no-deps", "--target", into, "-r", str(lock)],
        check=True,
    )
    return [into]


def run(target: str, pytest_args: list[str]) -> tuple[str, int, float, str]:
    started = time.monotonic()
    with tempfile.TemporaryDirectory() as extras:
        env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1")
        env["PYTHONPATH"] = os.pathsep.join([*source_paths(), *extra_dependencies(target, extras)])
        result = subprocess.run(
            [sys.executable, "-m", "pytest", "-c", str(ROOT / "pyproject.toml"), "--rootdir", str(ROOT / target),
             "-p", "no:cacheprovider", *pytest_args, "." if target == "tests/contract" else "tests"],
            cwd=ROOT / target, env=env, text=True, encoding="utf-8", stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        )
    return target, result.returncode, time.monotonic() - started, result.stdout


def main() -> int:
    args = sys.argv[1:]
    split = args.index("--") if "--" in args else len(args)
    targets, pytest_args = args[:split] or discover(), args[split + 1:]
    unknown = [t for t in targets if not (ROOT / t).is_dir()]
    if unknown or not targets:
        print(f"unknown or missing targets: {unknown}", file=sys.stderr)
        return 2
    with ThreadPoolExecutor(WORKERS) as pool:
        results = list(pool.map(lambda t: run(t, pytest_args), targets))
    for target, _, _, output in results:
        print(f"\n===== {target} =====\n{output.rstrip()}")
    print("\n===== summary =====")
    for target, code, seconds, _ in results:
        print(f"{'PASS' if code == 0 else 'FAIL'}: {target} ({seconds:.1f}s)")
    return int(any(code for _, code, _, _ in results))


if __name__ == "__main__":
    raise SystemExit(main())
