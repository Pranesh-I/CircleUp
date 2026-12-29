"""Generate everything derived from proto/. Run through generate.mjs.

With ``--check`` nothing is written; drift from the committed files fails.
"""
from __future__ import annotations

import json
import shutil
import sys
import tempfile
from pathlib import Path

import grpc_tools
from grpc_tools import protoc

ROOT = Path(__file__).resolve().parents[2]
PROTO = ROOT / "proto"
STUBS = ROOT / "packages/circleup-proto/src"
OPENAPI = ROOT / "gateway/openapi/openapi.v1.json"
TOPOLOGY = ROOT / "infra/rabbitmq/topology.json"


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


def comments(folder: Path) -> dict[str, str]:
    """Leading comments of RPCs and fields by full name; stubs do not keep them."""
    from google.protobuf import descriptor_pb2

    sources = sorted(p.relative_to(PROTO).as_posix() for p in PROTO.rglob("*.proto"))
    target = folder / "set.bin"
    protoc.main(["protoc", f"-I{PROTO}", f"-I{Path(grpc_tools.__file__).parent / '_proto'}", "--include_source_info",
                 f"--descriptor_set_out={target}", *sources])
    found = {}
    for file in descriptor_pb2.FileDescriptorSet.FromString(target.read_bytes()).file:
        for location in file.source_code_info.location:
            text = " ".join(location.leading_comments.split())
            path = list(location.path)
            if text and len(path) == 4 and path[0] == 6 and path[2] == 2:
                service = file.service[path[1]]
                found[f"{file.package}.{service.name}.{service.method[path[3]].name}"] = text
            elif text and len(path) == 4 and path[0] == 4 and path[2] == 2:
                message = file.message_type[path[1]]
                found[f"{file.package}.{message.name}.{message.field[path[3]].name}"] = text
    return found


def openapi(out: Path, folder: Path) -> bytes:
    """Build the document from the stubs just generated, not the committed ones."""
    sys.path[:0] = [str(out), str(ROOT / "packages/circleup-grpc/src"), str(ROOT / "packages/circleup-db/src"),
                    str(ROOT / "packages/circleup-events/src"), str(ROOT / "gateway/src")]
    from circleup_gateway.openapi import build_openapi
    from circleup_gateway.routes import load_routes

    return (json.dumps(build_openapi(load_routes(), comments(folder)), indent=2) + "\n").encode()


def topology() -> bytes:
    """RabbitMQ queues and permissions. Call after openapi(), which puts the new stubs on the path."""
    from circleup_events.contract import topology as build

    return (json.dumps(build(), indent=2) + "\n").encode()


def compare(expected: dict[str, bytes], actual: dict[str, bytes]) -> list[str]:
    return sorted(name for name in expected.keys() | actual.keys() if expected.get(name) != actual.get(name))


def main() -> int:
    check = "--check" in sys.argv[1:]
    sys.dont_write_bytecode = True
    with tempfile.TemporaryDirectory() as folder, tempfile.TemporaryDirectory() as work:
        out = Path(folder)
        stubs(out)
        documents = {OPENAPI: openapi(out, Path(work)), TOPOLOGY: topology()}
        drift = compare(files(out), files(STUBS))
        if not check and drift:
            shutil.rmtree(STUBS, ignore_errors=True)
            shutil.copytree(out, STUBS)
        for file, document in documents.items():
            if not file.exists() or file.read_bytes().replace(b"\r\n", b"\n") != document:
                drift.append(file.relative_to(ROOT).as_posix())
                if not check:
                    file.parent.mkdir(parents=True, exist_ok=True)
                    file.write_bytes(document)
    if check and drift:
        print("FAIL: generated files are stale; run node scripts/contracts/generate.mjs", *drift, sep="\n  ")
        return 1
    print("PASS: generated files are current" if check else f"generated; {len(drift)} files changed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
