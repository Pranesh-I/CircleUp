"""CU-014 static checks: database registry, ADR consistency and Compose wiring.

Live provisioning and least-privilege behaviour are verified separately by
scripts/infra/verify-databases.mjs (requires the Compose postgres service).
"""
from __future__ import annotations

import json
import re
from pathlib import Path

import yaml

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
    for service, entry in ENTRIES.items():
        block = re.search(rf"^  {service}:\n(.*?)(?=^  \S|^\S)", text, re.MULTILINE | re.DOTALL).group(1)
        assert "migrator" not in block, "migration credentials are never mounted into services"
        assert f"source: {entry['app_role']}_password" in block
        assert f"CIRCLEUP_DB_NAME: {entry['database']}" in block
        assert f"CIRCLEUP_DB_USER: {entry['app_role']}" in block
        assert f"CIRCLEUP_DB_SCHEMA: {entry['schema']}" in block
        assert len(re.findall(r"_app_password", block)) == 1
        assert f"./secrets/{entry['app_role']}_password.txt" in text
    assert "    - data_net\n" in text.split("services:\n", 1)[0], "domain services join data_net"


def test_migration_jobs_get_only_their_own_migrator_role():
    compose = yaml.safe_load((REPO / "infra/compose/compose.yaml").read_text(encoding="utf-8"))
    jobs = {name: job for name, job in compose["services"].items() if name.endswith("-migrate")}
    assert set(jobs) == {f"{service}-migrate" for service in ENTRIES}
    for service, entry in ENTRIES.items():
        job = jobs[f"{service}-migrate"]
        assert job["profiles"] == ["migrate"] and job["networks"] == ["data_net"] and job["restart"] == "no"
        assert job["image"] == f"circleup/{service}:dev"
        # The public CA certificate is there to verify the server (CU-053). Nothing else.
        assert job["secrets"] == [{"source": "circleup_ca_cert", "target": "ca.crt"},
                                  {"source": f"{entry['migrator_role']}_password", "target": "db_password"}]
        env = job["environment"]
        assert (env["CIRCLEUP_DB_NAME"], env["CIRCLEUP_DB_USER"], env["CIRCLEUP_DB_SCHEMA"]) == (
            entry["database"], entry["migrator_role"], entry["schema"])


def test_every_database_connection_verifies_the_server():
    services = yaml.safe_load((REPO / "infra/compose/compose.yaml").read_text(encoding="utf-8"))["services"]
    users = {name: s["environment"] for name, s in services.items() if "CIRCLEUP_DB_NAME" in s.get("environment", {})}
    assert set(users) == {*ENTRIES, *(f"{service}-migrate" for service in ENTRIES), "location-worker"}
    for name, env in users.items():
        assert (env["CIRCLEUP_DB_SSLMODE"], env["CIRCLEUP_DB_CA_FILE"]) == ("verify-full", "/run/secrets/ca.crt"), name


def test_only_location_reaches_redis_and_each_workload_as_its_own_user():
    services = yaml.safe_load((REPO / "infra/compose/compose.yaml").read_text(encoding="utf-8"))["services"]
    mounts = {name: {m["source"]: m["target"] for m in s.get("secrets", []) if isinstance(m, dict)}
              for name, s in services.items()}
    redis = {name: source for name, m in mounts.items() for source, target in m.items() if target == "redis_password"}
    assert redis == {"location-svc": "location_svc_redis_password", "location-worker": "location_worker_redis_password"}
    for name in redis:
        assert services[name]["environment"]["CIRCLEUP_REDIS_USER"] == name
    assert mounts["location-worker"] == {
        "circleup_ca_cert": "ca.crt", "location-worker_tls_cert": "tls.crt", "location-worker_tls_key": "tls.key",
        "location_svc_app_password": "db_password", "location_worker_redis_password": "redis_password"}


def test_only_media_reaches_object_storage_and_the_opt_in_proxy_listens_on_loopback():
    compose, browser = (yaml.safe_load((REPO / "infra/compose" / file).read_text(encoding="utf-8"))["services"]
                        for file in ("compose.yaml", "storage-browser.yaml"))
    assert set(browser) == {"object-storage-edge"} and not set(browser) & set(compose)
    services = {**compose, **browser}
    assert {name for name, s in services.items() if "storage_net" in s.get("networks", [])} == {
        "media-svc", "object-storage", "object-storage-edge"}
    accounts = {name for name, s in services.items() for m in s.get("secrets", [])
                if "storage_password" in (m["source"] if isinstance(m, dict) else m)}
    assert accounts == {"media-svc", "object-storage"}
    storage, edge = services["object-storage"], services["object-storage-edge"]
    assert storage["networks"] == ["storage_net"] and "ports" not in storage
    # The proxy holds no credential and cannot reach the databases or the services.
    assert edge["secrets"] == [{"source": "circleup_ca_cert", "target": "ca.crt"}]
    assert set(edge["networks"]) == {"storage_net", "media_net"}
    assert [port.split(":")[0] for port in edge["ports"]] == ["127.0.0.1"]
    for service in (storage, edge):
        assert service["image"].startswith("cgr.dev/chainguard/") and "@sha256:" in service["image"]


def test_only_identity_has_the_contact_reference_key():
    services = yaml.safe_load((REPO / "infra/compose/compose.yaml").read_text(encoding="utf-8"))["services"]
    assert [name for name, s in services.items() if "contact_reference_key" in str(s)] == ["identity-svc"]


def test_provisioner_never_drops_anything():
    script = (REPO / "scripts/infra/provision-databases.mjs").read_text(encoding="utf-8")
    assert re.search(r"\bDROP\b", script.replace("dropped", "")) is None
    assert "TEMPLATE template0" in script and "REVOKE ALL ON DATABASE" in script
    assert "PASSWORD '${verifierFor(role)}'" in script, "only SCRAM verifiers are sent to the server"
