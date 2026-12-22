#!/usr/bin/env node
// CU-012: run the shared gRPC platform test suite in a pinned Linux container.
//
// Why a container: host security products can intercept loopback TLS (seen on
// Windows with AVG Web Shield), which makes real mTLS tests fail for reasons
// unrelated to CircleUp. The container uses the same image pin as the CU-011
// probes, mounts the repository read-only, installs only hash-locked
// dependencies and leaves no image, volume or container behind.
//
// Usage: node scripts/platform/test-grpc-platform.mjs [extra pytest args]
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const IMAGE =
  "python:3.13-alpine@sha256:2dafa4c95926379dcc636436837cce19e084c7c42cf65f141e011529febca06e";
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const pytestArgs = process.argv.slice(2).map((arg) => `'${arg.replaceAll("'", "'\\''")}'`).join(" ");

const script = [
  "set -eu",
  "python -m venv /tmp/venv",
  "/tmp/venv/bin/pip install --quiet --disable-pip-version-check --no-cache-dir --only-binary=:all: --require-hashes -r /repo/packages/circleup-grpc/requirements-dev.lock.txt",
  "cd /repo/packages/circleup-grpc",
  `/tmp/venv/bin/python -m pytest -p no:cacheprovider ${pytestArgs}`,
].join("\n");

const result = spawnSync(
  "docker",
  [
    "run", "--rm",
    "--read-only", "--tmpfs", "/tmp:exec,size=512m",
    "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
    "--user", "65534:65534",
    "-e", "HOME=/tmp", "-e", "PYTHONDONTWRITEBYTECODE=1",
    "-v", `${repo}:/repo:ro`,
    IMAGE, "sh", "-c", script,
  ],
  { stdio: "inherit" },
);
if (result.error) {
  console.error(`FAIL: could not run docker: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
