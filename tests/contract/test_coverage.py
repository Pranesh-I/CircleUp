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


def test_revocation_budget_adds_up_to_five_seconds():
    text = (REPO / "docs/requirements/business-rules-v1.md").read_text(encoding="utf-8")
    section = text.split("## Five-second revocation budget", 1)[1].split("\n## ", 1)[0]
    steps = [float(s) for s in re.findall(r"^\| [^|*]+ \| ([\d.]+) s \|$", section, re.M)]
    total = float(re.search(r"\*\*Total\*\* \| \*\*([\d.]+) s", section)[1])
    assert len(steps) == 3 and sum(steps) == total <= 5.0
    renewal, timeout = (float(s) for s in re.search(r"every ([\d.]+) s, with a ([\d.]+) s timeout", section).groups())
    assert 2 * renewal + timeout <= steps[0], "one failed check must not end a session"


def test_role_table_covers_every_action():
    """Each action that Group authorizes has a row in the approved table."""
    source = (REPO / "proto/circleup/common/v1/actions.proto").read_text("utf-8")
    actions = set(re.findall(r"^  ACTION_(\w+) = [1-9]", source, re.M))
    rows = {
        "GROUP_VIEW": "View the group", "GROUP_UPDATE": "Edit the name", "GROUP_CLOSE": "Close the group",
        "MEMBER_INVITE": "Invite;", "MEMBER_REMOVE": "Remove a member", "OWNERSHIP_TRANSFER": "Transfer ownership",
        "LOCATION_SHARE": "Share own location", "LOCATION_VIEW": "View shared locations", "PIN_CREATE": "Add a pin",
        "PHOTO_UPLOAD": "Upload a photo", "PHOTO_VIEW": "View and download photos", "PHOTO_DELETE": "Delete a photo",
        "EXPENSE_CREATE": "Add an expense", "EXPENSE_VIEW": "View expenses", "EXPENSE_UPDATE": "Change or void an expense",
        "SETTLEMENT_PROPOSE": "Propose a settlement", "SETTLEMENT_DECIDE": "Confirm or reject",
        "CALL_START": "Start, join", "CALL_JOIN": "Start, join", "CALL_VIEW": "View the group", "CALL_END": "End a call",
        "EVENT_CREATE": "Create an event", "EVENT_VIEW": "View and answer", "EVENT_UPDATE": "Change, cancel or trigger",
        "EVENT_RSVP": "View and answer", "MESSAGE_SEND": "Write a message"}
    assert set(rows) == actions
    report = (REPO / "docs/contract-coverage.md").read_text("utf-8")
    table = report.split("### While the group is active", 1)[1].split("### ", 1)[0]
    for action, row in rows.items():
        assert f"| {row}" in table, action
