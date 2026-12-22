#!/usr/bin/env bash

set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

echo "Running CircleUp repository smoke checks..."

required_files=(
    "README.md"
    ".gitignore"
    ".env.example"
    ".github/CODEOWNERS"
    ".github/pull_request_template.md"
    "docs/development-workflow.md"
    "docs/requirements/baseline-v2.md"
    "docs/requirements/business-rules-v1.md"
    "docs/requirements/mvp-v1.md"
    "docs/adr/README.md"
    "packages/circleup-grpc/pyproject.toml"
    "packages/circleup-grpc/requirements.lock.txt"
    "packages/circleup-grpc/requirements-dev.lock.txt"
    "infra/postgres/service-databases.json"
)

for file in "${required_files[@]}"; do
    if [[ ! -f "$file" ]]; then
        echo "FAIL: Missing required file: $file"
        exit 1
    fi

    echo "PASS: $file exists"
done

if ! git check-ignore -q .env; then
    echo "FAIL: .env must be ignored by Git"
    exit 1
fi

echo "PASS: .env is ignored"

echo "All repository smoke checks passed."