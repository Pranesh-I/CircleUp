"""CU-016: the coverage report names every method and event, and nothing that does not exist."""
from __future__ import annotations

import re
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]


def test_coverage_matrix_matches_the_contracts():
    report = (REPO / "docs/contract-coverage.md").read_text(encoding="utf-8")
    matrix = report.split("## Traceability matrix", 1)[1].split("### Methods used", 1)[0]
    contracts = "\n".join(p.read_text(encoding="utf-8") for p in (REPO / "proto").rglob("*.proto"))
    methods = set(re.findall(r"^  rpc (\w+)\(", contracts, re.M))
    events = set(re.findall(r"^    (\w+) \w+ = 1\d;$", contracts, re.M))
    assert len(methods) > 100 and "AccountDeleted" in events
    assert set(re.findall(r"`([A-Z]\w+)`", matrix)) == methods | events


def test_only_expense_may_keep_pseudonymized_records():
    """The erasure table must cover exactly the services that consume AccountDeleted."""
    text = (REPO / "docs/domain-events.md").read_text(encoding="utf-8")
    rows = dict(re.findall(r"^\| (\w+) \| [^|]+ \| ([^|]+) \|$", text, re.M))
    assert {s for s, report in rows.items() if "PSEUDONYMIZED" in report} == {"Expense"}
    assert {"Group", "Expense", "Location", "Media", "Call", "Event", "Notification"} <= set(rows)
