"""The service as its program connects it: settings from the environment, real PostgreSQL and Redis, Group down."""
from __future__ import annotations

import uuid

import pytest
from conftest import redis_environment, redis_settings

from circleup.location.v1 import location_pb2 as l
from circleup.location.v1 import location_pb2_grpc
from circleup_grpc import ConfigurationError, secure_channel
from circleup_grpc.context import actor_var
from circleup_grpc.testing import client_tls, serve, signed_actor
from location_svc.app import Application


@pytest.fixture
def environment(database, pki, tmp_path, monkeypatch):
    redis_settings("location-svc")  # skips without Redis
    (tmp_path / "db").write_text(database.app.password)
    for key, value in {
        **redis_environment("location-svc"), "CIRCLEUP_SERVICE_NAME": "location-svc",
        "CIRCLEUP_TLS_DIR": str(pki["location-svc"]),
        "CIRCLEUP_DB_HOST": database.app.host, "CIRCLEUP_DB_PORT": str(database.app.port), "CIRCLEUP_DB_NAME": database.app.name,
        "CIRCLEUP_DB_USER": database.app.user, "CIRCLEUP_DB_SCHEMA": database.app.schema,
        "CIRCLEUP_DB_PASSWORD_FILE": str(tmp_path / "db"),
        "CIRCLEUP_BROKER_HOST": "127.0.0.1", "CIRCLEUP_BROKER_PASSWORD_FILE": str(tmp_path / "db")}.items():
        monkeypatch.setenv(key, value)


async def test_it_serves_with_the_settings_of_its_environment(environment, pki, fails):
    application = Application()
    async with application.lifespan(), serve("location-svc", [application.register], pki) as port:
        async with secure_channel("location-svc", client_tls("api-gateway", pki), host="127.0.0.1", port=port) as channel:
            stub = location_pb2_grpc.LocationServiceStub(channel)
            token = actor_var.set(signed_actor(pki, str(uuid.uuid4())))
            try:
                assert not (await stub.ListMySharing(l.ListMySharingRequest())).sessions
                with fails("UNAVAILABLE"):  # nobody answers as Group
                    await stub.StartSharing(l.StartSharingRequest(
                        group_id=str(uuid.uuid4()), duration=l.SHARING_DURATION_ONE_HOUR, consent=True))
            finally:
                actor_var.reset(token)


async def test_a_missing_setting_is_a_configuration_error(environment, monkeypatch):
    monkeypatch.delenv("CIRCLEUP_REDIS_HOST")
    with pytest.raises(ConfigurationError, match="CIRCLEUP_REDIS_HOST"):
        async with Application().lifespan():
            pass
