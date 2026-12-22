"""CU-014 static checks: database registry, ADR consistency and Compose wiring.

Live provisioning and least-privilege behaviour are verified separately by
scripts/infra/verify-databases.mjs (requires the Compose postgres service).
"""
from __future__ import annotations

import json
import re
from pathlib import Path

from circleup_grpc.registry import SERVICE_PORTS

REPO = Path(__file__).resolve().parents[3]
REGISTRY = json.loads((REPO / "infra/postgres/service-databases.json").read_text(encoding="utf-8"))
ENTRIES = {entry["service"]: entry for entry in REGISTRY["services"]}
IDENT = re.compile(r"^[a-z][a-z0-9_]{0,62}$")


def test_registry_covers_exactly_the_eight_services():
    assert list(ENTRIES) == list(SERVICE_PORTS)


def test_registry_matches_adr_owned_databases():
    adr = (REPO / "docs/adr/README.md").read_text(encoding="utf-8")
    rows = dict(re.findall(r"^\| `services/([a-z-]+)` \| \d+ \| `([a-z_]+)` \|$", adr, re.MULTILINE))
    assert rows == {service: entry["database"] for service, entry in ENTRIES.items()}


def test_identifiers_are_safe_unique_and_conventional():
    names = []
    for service, entry in ENTRIES.items():
        package = service.replace("-", "_")
        assert entry["schema"] == package
        assert entry["app_role"] == f"{package}_app"
        assert entry["migrator_role"] == f"{package}_migrator"
        for key in ("database", "schema", "app_role", "migrator_role"):
            assert IDENT.fullmatch(entry[key]), entry[key]
            names.append(entry[key])
    assert len(names) == len(set(names))


def test_connection_limits_fit_default_server_capacity():
    limits = REGISTRY["connection_limits"]
    total = len(ENTRIES) * (limits["app"] + limits["migrator"])
    assert total <= 100 - 3 - 10, "leave superuser-reserved and admin headroom under max_connections=100"


def test_compose_services_use_only_their_own_app_role():
    text = (REPO / "infra/compose/compose.yaml").read_text(encoding="utf-8")
    assert "migrator" not in text, "migration credentials are never mounted into services"
    for service, entry in ENTRIES.items():
        block = re.search(rf"^  {service}:\n(.*?)(?=^  \S|^\S)", text, re.MULTILINE | re.DOTALL).group(1)
        assert f"source: {entry['app_role']}_password" in block
        assert f"CIRCLEUP_DB_NAME: {entry['database']}" in block
        assert f"CIRCLEUP_DB_USER: {entry['app_role']}" in block
        assert f"CIRCLEUP_DB_SCHEMA: {entry['schema']}" in block
        assert len(re.findall(r"_app_password", block)) == 1
        assert f"./secrets/{entry['app_role']}_password.txt" in text
    assert "    - data_net\n" in text.split("services:\n", 1)[0], "domain services join data_net"


def test_provisioner_never_drops_anything():
    script = (REPO / "scripts/infra/provision-databases.mjs").read_text(encoding="utf-8")
    assert re.search(r"\bDROP\b", script.replace("dropped", "")) is None
    assert "TEMPLATE template0" in script and "REVOKE ALL ON DATABASE" in script
    assert "PASSWORD '${verifierFor(role)}'" in script, "only SCRAM verifiers are sent to the server"
