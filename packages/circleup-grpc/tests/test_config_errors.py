from __future__ import annotations

import json
from pathlib import Path

import grpc
import pytest

from circleup_grpc import ConfigurationError, ServiceSettings, TlsMaterial, errors
from circleup_grpc.registry import RESERVED_PORTS, SERVICE_PORTS, workload_from_spiffe_id

REPO = Path(__file__).resolve().parents[3]


def test_registry_matches_pki_inventory_and_reserves_50053():
    identities = set(json.loads((REPO / "infra/pki/identities.json").read_text()))
    assert len(SERVICE_PORTS) == 8
    assert set(SERVICE_PORTS) <= identities
    assert 50053 in RESERVED_PORTS and 50053 not in SERVICE_PORTS.values()
    assert {p.name for p in (REPO / "services").iterdir() if p.is_dir()} == set(SERVICE_PORTS)


def test_from_env_uses_registry_port_and_defaults():
    settings = ServiceSettings.from_env({"CIRCLEUP_SERVICE_NAME": "expense-svc"})
    assert settings.port == 50054
    assert settings.allowed_peers == {"api-gateway"}
    assert settings.tls_dir == Path("/run/secrets")
    assert settings.bind_host == "0.0.0.0"


def test_from_env_parses_overrides():
    settings = ServiceSettings.from_env(
        {
            "CIRCLEUP_SERVICE_NAME": "location-svc",
            "CIRCLEUP_GRPC_PORT": "50055",
            "CIRCLEUP_ALLOWED_PEERS": "api-gateway, location-worker",
            "CIRCLEUP_TLS_DIR": "/tmp/tls",
            "CIRCLEUP_GRPC_SHUTDOWN_GRACE_SECONDS": "5",
            "CIRCLEUP_LOG_LEVEL": "debug",
            "CIRCLEUP_LOG_FORMAT": "text",
        }
    )
    assert settings.allowed_peers == {"api-gateway", "location-worker"}
    assert settings.shutdown_grace_seconds == 5.0
    assert settings.log_level == "DEBUG" and settings.log_json is False


@pytest.mark.parametrize(
    ("env", "message"),
    [
        ({}, "CIRCLEUP_SERVICE_NAME is required"),
        ({"CIRCLEUP_SERVICE_NAME": "policy-svc"}, "unknown CIRCLEUP_SERVICE_NAME"),
        ({"CIRCLEUP_SERVICE_NAME": "group-svc", "CIRCLEUP_GRPC_PORT": "50053"}, "reserved"),
        ({"CIRCLEUP_SERVICE_NAME": "group-svc", "CIRCLEUP_GRPC_PORT": "50051"}, "registry port 50052"),
        ({"CIRCLEUP_SERVICE_NAME": "group-svc", "CIRCLEUP_GRPC_PORT": "0"}, "not 0"),
        ({"CIRCLEUP_SERVICE_NAME": "group-svc", "CIRCLEUP_GRPC_PORT": "x"}, "must be an integer"),
        ({"CIRCLEUP_SERVICE_NAME": "group-svc", "CIRCLEUP_ALLOWED_PEERS": "rabbitmq"}, "unknown peer"),
        ({"CIRCLEUP_SERVICE_NAME": "group-svc", "CIRCLEUP_ALLOWED_PEERS": " , "}, "must not be empty"),
        ({"CIRCLEUP_SERVICE_NAME": "group-svc", "CIRCLEUP_ALLOWED_PEERS": "group-svc"}, "itself"),
        ({"CIRCLEUP_SERVICE_NAME": "group-svc", "CIRCLEUP_GRPC_SHUTDOWN_GRACE_SECONDS": "0"}, "grace"),
        ({"CIRCLEUP_SERVICE_NAME": "group-svc", "CIRCLEUP_LOG_LEVEL": "TRACE"}, "log level"),
        ({"CIRCLEUP_SERVICE_NAME": "group-svc", "CIRCLEUP_GRPC_MAX_MESSAGE_BYTES": "1"}, "message size"),
    ],
)
def test_invalid_configuration_fails_fast(env, message):
    with pytest.raises(ConfigurationError, match=message):
        ServiceSettings.from_env(env)


def test_tls_material_errors_name_file_without_content(tmp_path):
    with pytest.raises(ConfigurationError, match="TLS file not found"):
        TlsMaterial.from_dir(tmp_path)
    (tmp_path / "ca.crt").write_text("not a pem")
    with pytest.raises(ConfigurationError, match="not a PEM certificate"):
        TlsMaterial.from_dir(tmp_path)


def test_server_refuses_to_build_without_tls(tmp_path):
    from circleup_grpc import GrpcService

    settings = ServiceSettings("group-svc", 0, tls_dir=tmp_path)
    with pytest.raises(ConfigurationError):
        GrpcService(settings)


def test_spiffe_parsing():
    assert workload_from_spiffe_id("spiffe://circleup.local/api-gateway") == "api-gateway"
    assert workload_from_spiffe_id("spiffe://evil.example/api-gateway") is None
    assert workload_from_spiffe_id("spiffe://circleup.local/a/b") is None
    assert workload_from_spiffe_id("spiffe://circleup.local/") is None


def test_error_classes_have_distinct_codes_and_validate_inputs():
    classes = [
        errors.InvalidArgument, errors.NotFound, errors.AlreadyExists, errors.Unauthenticated,
        errors.PermissionDenied, errors.FailedPrecondition, errors.Conflict,
        errors.ResourceExhausted, errors.Unavailable, errors.DeadlineExceeded,
    ]
    assert len({cls.status_code for cls in classes}) == len(classes)
    assert all(cls.status_code != grpc.StatusCode.INTERNAL for cls in classes)
    assert errors.Conflict("x").reason == "CONFLICT"
    with pytest.raises(ValueError):
        errors.NotFound("")
    with pytest.raises(ValueError):
        errors.NotFound("x", reason="lower-case")
