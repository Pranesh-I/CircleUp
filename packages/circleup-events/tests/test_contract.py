"""CU-016: broker permissions follow the event contracts."""
from __future__ import annotations

import json
import re
from pathlib import Path

import pytest
import yaml

from circleup_events.config import BrokerSettings
from circleup_events.contract import DEAD_EXCHANGE, EVENT_TYPES, EXCHANGE, topology
from circleup_grpc import ConfigurationError
from circleup_grpc.registry import SERVICE_PORTS

REPO = Path(__file__).resolve().parents[3]
TOPOLOGY = topology()
SERVICES = sorted(SERVICE_PORTS)


def test_committed_topology_is_current():
    assert json.loads((REPO / "infra/rabbitmq/topology.json").read_text(encoding="utf-8")) == TOPOLOGY


@pytest.mark.parametrize("service", SERVICES)
def test_each_service_reaches_only_its_own_events(service):
    [access] = [p for p in TOPOLOGY["permissions"] if p["user"] == service]
    [topic] = [p for p in TOPOLOGY["topic_permissions"] if p["user"] == service]
    assert access["configure"] == topic["read"] == "^$"
    own = {t.queue(service) for t in EVENT_TYPES.values() if service in t.consumers}
    assert {q["name"] for q in TOPOLOGY["queues"] if re.search(access["read"], q["name"])} == own
    assert re.search(access["write"], EXCHANGE)
    for name in ("", "amq.default", "amq.topic", DEAD_EXCHANGE, f"x{EXCHANGE}", EXCHANGE.replace(".", "-")):
        assert not re.search(access["write"], name), name
    for kind in EVENT_TYPES.values():
        assert bool(re.search(topic["write"], kind.routing_key)) == (service in kind.producers), kind.name
        assert not re.search(topic["write"], f"{kind.routing_key}.x")


def test_queues_are_durable_and_never_drop_messages():
    names = {q["name"] for q in TOPOLOGY["queues"]}
    for queue in TOPOLOGY["queues"]:
        arguments = queue["arguments"]
        assert queue["durable"] and not queue["auto_delete"] and arguments["x-queue-type"] == "quorum"
        assert not {"x-message-ttl", "x-max-length", "x-expires"} & set(arguments)
        if not queue["name"].endswith(".dead"):
            assert arguments["x-dead-letter-exchange"] == DEAD_EXCHANGE and f"{queue['name']}.dead" in names
            assert arguments["x-dead-letter-strategy"] == "at-least-once"
    assert {b["destination"] for b in TOPOLOGY["bindings"]} == names
    assert not any("password" in key for user in TOPOLOGY["users"] for key in user)


def test_each_container_gets_only_its_own_broker_password():
    compose = yaml.safe_load((REPO / "infra/compose/compose.yaml").read_text(encoding="utf-8"))
    for name, container in compose["services"].items():
        secrets = [s if isinstance(s, str) else s["source"] for s in container.get("secrets", [])]
        expected = [f"{name.replace('-', '_')}_broker_password"] if name in SERVICE_PORTS else []
        assert [s for s in secrets if s.endswith("_broker_password")] == expected, name
        assert ("rabbitmq_password" in secrets) == (name == "rabbitmq"), name


def test_settings_validate_and_hide_the_password(tmp_path):
    secret = tmp_path / "pw"
    secret.write_text("hunter2\n")
    env = {"CIRCLEUP_SERVICE_NAME": "group-svc", "CIRCLEUP_BROKER_HOST": "rabbitmq", "CIRCLEUP_BROKER_PASSWORD_FILE": str(secret)}
    settings = BrokerSettings.from_env(env)
    assert settings.password == "hunter2" and "hunter2" not in repr(settings) and settings.port == 5671
    for change in ({"CIRCLEUP_BROKER_HOST": ""}, {"CIRCLEUP_BROKER_PASSWORD_FILE": str(tmp_path / "none")}):
        with pytest.raises(ConfigurationError):
            BrokerSettings.from_env({**env, **change})
