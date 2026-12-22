"""Generate everything derived from proto/. Run through generate.mjs.

With ``--check`` nothing is written; drift from the committed files fails.
"""
from __future__ import annotations

import shutil
import sys
import tempfile
from pathlib import Path

import grpc_tools
from grpc_tools import protoc

ROOT = Path(__file__).resolve().parents[2]
PROTO = ROOT / "proto"
STUBS = ROOT / "packages/circleup-proto/src"


def files(folder: Path) -> dict[str, bytes]:
    return {p.relative_to(folder).as_posix(): p.read_bytes().replace(b"\r\n", b"\n")
            for p in sorted(folder.rglob("*")) if p.is_file() and "__pycache__" not in p.parts}


def stubs(out: Path) -> None:
    sources = sorted(p.relative_to(PROTO).as_posix() for p in PROTO.rglob("*.proto"))
    services = [s for s in sources if "/common/" not in s]
    include = [f"-I{PROTO}", f"-I{Path(grpc_tools.__file__).parent / '_proto'}"]
    if protoc.main(["protoc", *include, f"--python_out={out}", f"--pyi_out={out}", *sources]):
        raise SystemExit("protoc failed")
    if protoc.main(["protoc", *include, f"--grpc_python_out={out}", *services]):
        raise SystemExit("protoc failed")


def compare(expected: dict[str, bytes], actual: dict[str, bytes]) -> list[str]:
    return sorted(name for name in expected.keys() | actual.keys() if expected.get(name) != actual.get(name))


def main() -> int:
    check = "--check" in sys.argv[1:]
    with tempfile.TemporaryDirectory() as folder:
        out = Path(folder)
        stubs(out)
        drift = compare(files(out), files(STUBS))
        if not check and drift:
            shutil.rmtree(STUBS, ignore_errors=True)
            shutil.copytree(out, STUBS)
    if check and drift:
        print("FAIL: generated files are stale; run node scripts/contracts/generate.mjs", *drift, sep="\n  ")
        return 1
    print("PASS: generated files are current" if check else f"generated; {len(drift)} files changed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
