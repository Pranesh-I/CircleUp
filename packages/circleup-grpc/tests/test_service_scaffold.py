"""CU-013 static checks: service Dockerfiles, entrypoints, Compose and build context.

Runtime behaviour of the built images is verified separately by
scripts/platform/verify-service-images.mjs (requires Docker).
"""
from __future__ import annotations

import importlib
import re
import sys
from pathlib import Path

import pytest
import yaml

import circleup_grpc.server as server_module
from circleup_grpc import ServiceSettings
from circleup_grpc.registry import CALLER_WORKLOADS, SERVICE_PEERS, SERVICE_PORTS

REPO = Path(__file__).resolve().parents[3]
BASE_IMAGE = "python:3.13-alpine@sha256:2dafa4c95926379dcc636436837cce19e084c7c42cf65f141e011529febca06e"
SERVICES = sorted(SERVICE_PORTS)


def package(service: str) -> str:
    return service.replace("-", "_")


@pytest.fixture(scope="module", autouse=True)
def service_sources():
    paths = [str(REPO / "services" / s / "src") for s in SERVICES]
    sys.path[:0] = paths
    yield
    for p in paths:
        sys.path.remove(p)


@pytest.mark.parametrize("service", SERVICES)
def test_dockerfile_contract(service):
    text = (REPO / "services" / service / "Dockerfile").read_text(encoding="utf-8")
    froms = re.findall(r"^FROM\s+(\S+)", text, re.MULTILINE)
    assert froms == [BASE_IMAGE, "deps", BASE_IMAGE], "every base is the CU-011 pinned digest"
    assert "--require-hashes" in text and "--only-binary=:all:" in text
    assert "COPY packages/circleup-grpc/requirements.lock.txt" in text
    assert f"CIRCLEUP_SERVICE_NAME={service}" in text
    assert re.search(r"^USER 10001:10001$", text, re.MULTILINE)
    assert re.findall(r"^EXPOSE (\d+)$", text, re.MULTILINE) == [str(SERVICE_PORTS[service])]
    assert "50053" not in text
    assert "circleup_grpc.health_probe" in text and "HEALTHCHECK" in text
    assert re.search(rf'^ENTRYPOINT \["python", "-m", "{package(service)}"\]$', text, re.MULTILINE)
    assert "STOPSIGNAL SIGTERM" in text
    copies = re.findall(r"^COPY (?!--from)(\S+)", text, re.MULTILINE)
    assert copies == [
        "packages/circleup-grpc/requirements.lock.txt",
        "packages/circleup-db/requirements.lock.txt",
        f"services/{service}/requirements.lock.txt",
        "packages/circleup-grpc/src/circleup_grpc",
        "packages/circleup-db/src/circleup_db",
        f"services/{service}/src/{package(service)}",
    ], "an image copies only the lock, the platform and its own service code"


@pytest.mark.parametrize("service", SERVICES)
def test_entrypoint_pins_its_service(service, monkeypatch):
    module = importlib.import_module(f"{package(service)}.__main__")
    assert importlib.import_module(package(service)).SERVICE_NAME == service
    calls = []
    monkeypatch.setattr(module, "run", lambda *a, **kw: calls.append((a, kw)))
    module.main()
    assert calls and calls[0][1]["expected_service"] == service


def test_run_refuses_other_service_without_traceback(monkeypatch, capsys, pki):
    monkeypatch.setenv("CIRCLEUP_SERVICE_NAME", "expense-svc")
    monkeypatch.setenv("CIRCLEUP_TLS_DIR", str(pki["group-svc"]))
    with pytest.raises(SystemExit) as info:
        server_module.run(expected_service="group-svc")
    assert info.value.code == 2
    err = capsys.readouterr().err
    assert "this entrypoint serves 'group-svc'" in err and "Traceback" not in err


def test_run_reports_missing_tls_as_configuration_error(monkeypatch, capsys, tmp_path):
    monkeypatch.setenv("CIRCLEUP_SERVICE_NAME", "group-svc")
    monkeypatch.setenv("CIRCLEUP_TLS_DIR", str(tmp_path))
    with pytest.raises(SystemExit) as info:
        server_module.run(expected_service="group-svc")
    assert info.value.code == 2
    assert "TLS file not found" in capsys.readouterr().err


def test_dockerignore_is_an_allowlist_excluding_secrets():
    lines = [
        line.strip()
        for line in (REPO / ".dockerignore").read_text(encoding="utf-8").splitlines()
        if line.strip() and not line.startswith("#")
    ]
    assert lines[0] == "*", "context must start from exclude-everything"
    admitted = [line[1:] for line in lines if line.startswith("!")]
    assert admitted == [
        "packages/circleup-grpc/requirements.lock.txt",
        "packages/circleup-grpc/src/",
        "packages/circleup-db/requirements.lock.txt",
        "packages/circleup-db/src/",
        "services/*/src/",
        "services/*/requirements.lock.txt",
    ]
    assert not any(word in a for a in admitted for word in ("secret", "infra", ".env", ".venv"))


def test_compose_services_profile_contract():
    text = (REPO / "infra/compose/compose.yaml").read_text(encoding="utf-8")
    assert "profiles: [services]" in text
    assert re.search(r"^\s+ports:", text, re.MULTILINE) is None, "no host port publication"
    for service in SERVICES:
        block = re.search(rf"^  {service}:\n(.*?)(?=^  \S|^\S)", text, re.MULTILINE | re.DOTALL)
        assert block, f"{service} missing from compose"
        body = block.group(1)
        assert "<<: *domain-service" in body
        assert f"dockerfile: services/{service}/Dockerfile" in body
        assert f"source: {service}_tls_key" in body and f"source: {service}_tls_cert" in body
        assert len(re.findall(r"_tls_(?:key|cert)", body)) == 2, "only its own identity"
        assert f"./secrets/pki/runtime/{service}/tls.key" in text
    assert "authority" not in text


def test_service_folders_keep_the_scaffold_contract():
    """Tracks may add files; the pieces shared tooling relies on must stay."""
    for service in SERVICES:
        root = REPO / "services" / service
        for name in ("Dockerfile", "requirements.in", "requirements.lock.txt",
                     f"src/{package(service)}/__init__.py", f"src/{package(service)}/__main__.py"):
            assert (root / name).is_file(), f"{service}: {name} missing"
        assert [p.name for p in (root / "src").iterdir() if p.is_dir() and p.name != "__pycache__"] == [package(service)]


def test_compose_allowlists_match_the_peer_registry():
    compose = yaml.safe_load((REPO / "infra/compose/compose.yaml").read_text(encoding="utf-8"))
    assert set(SERVICE_PEERS) == set(SERVICE_PORTS)
    for service, peers in SERVICE_PEERS.items():
        configured = compose["services"][service]["environment"]["CIRCLEUP_ALLOWED_PEERS"]
        assert set(configured.split(",")) == peers, service
        assert "api-gateway" in peers and service not in peers and peers <= CALLER_WORKLOADS


def test_settings_defaults_match_image_environment():
    settings = ServiceSettings.from_env({"CIRCLEUP_SERVICE_NAME": "call-svc", "CIRCLEUP_TLS_DIR": "/run/secrets"})
    assert settings.port == 50057 and str(settings.tls_dir).replace("\\", "/") == "/run/secrets"
