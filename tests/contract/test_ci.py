"""CU-147: workflow and tool pinning policy."""
from __future__ import annotations

import json
import re
from pathlib import Path

import yaml

REPO = Path(__file__).resolve().parents[2]
WORKFLOWS = {p.name: p.read_text(encoding="utf-8") for p in (REPO / ".github/workflows").glob("*.yml")}


def test_actions_and_images_are_pinned_to_digests():
    for name, text in WORKFLOWS.items():
        for action in re.findall(r"uses:\s*(\S+)", text):
            assert re.fullmatch(r"[\w./-]+@[0-9a-f]{40}", action), f"{name}: {action}"
    for image in json.loads((REPO / "scripts/ci/tools.json").read_text(encoding="utf-8")).values():
        assert re.search(r"@sha256:[0-9a-f]{64}$", image)
    postgres = yaml.safe_load(WORKFLOWS["ci-pull-request.yml"])["jobs"]["unit-tests"]["services"]["postgres"]["image"]
    compose = yaml.safe_load((REPO / "infra/compose/compose.yaml").read_text(encoding="utf-8"))
    assert postgres == compose["services"]["postgres"]["image"]


def test_workflows_are_read_only_and_use_no_repository_secrets():
    for name, text in WORKFLOWS.items():
        workflow = yaml.safe_load(text)
        assert workflow["permissions"] == {"contents": "read"}, name
        assert all("permissions" not in job for job in workflow["jobs"].values()), name
        assert not re.search(r"\$\{\{[^}]*secrets\.", text) and "pull_request_target" not in text, name


def test_summary_job_waits_for_every_other_job():
    jobs = yaml.safe_load(WORKFLOWS["ci-pull-request.yml"])["jobs"]
    assert set(jobs["pr-checks"]["needs"]) == set(jobs) - {"pr-checks"} and jobs["pr-checks"]["if"] == "always()"
