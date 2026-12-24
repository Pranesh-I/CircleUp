"""The service as its program connects it: settings from the environment, real PostgreSQL, everything else down."""
from __future__ import annotations

import logging
import uuid

import pytest
from fakes import KEY, SECRET

from call_svc import __main__ as main
from call_svc import app
from circleup.call.v1 import call_pb2 as c
from circleup.call.v1 import call_pb2_grpc
from circleup_grpc import secure_channel
from circleup_grpc.context import actor_var
from circleup_grpc.testing import client_tls, serve, signed_actor


@pytest.fixture
def environment(monkeypatch, tmp_path, database, pki):
    (tmp_path / "password").write_text(database.app.password)
    (tmp_path / "secret").write_text(SECRET)
    for name, value in {
        "CIRCLEUP_SERVICE_NAME": "call-svc", "CIRCLEUP_TLS_DIR": str(pki["call-svc"]),
        "CIRCLEUP_DB_HOST": database.app.host, "CIRCLEUP_DB_PORT": str(database.app.port),
        "CIRCLEUP_DB_NAME": database.app.name, "CIRCLEUP_DB_USER": database.app.user, "CIRCLEUP_DB_SCHEMA": "call_svc",
        "CIRCLEUP_DB_PASSWORD_FILE": str(tmp_path / "password"),
        "CIRCLEUP_BROKER_HOST": "127.0.0.1", "CIRCLEUP_BROKER_PASSWORD_FILE": str(tmp_path / "password"),
        "CIRCLEUP_LIVEKIT_URL": "https://127.0.0.1:1", "CIRCLEUP_LIVEKIT_PUBLIC_URL": "wss://127.0.0.1:1",
        "CIRCLEUP_LIVEKIT_API_KEY": KEY, "CIRCLEUP_LIVEKIT_API_SECRET_FILE": str(tmp_path / "secret"),
        "CIRCLEUP_LIVEKIT_CA_FILE": str(pki["call-svc"] / "ca.crt")}.items():
        monkeypatch.setenv(name, value)
    return monkeypatch


@pytest.mark.parametrize("configured", [True, False])
async def test_it_serves_without_its_neighbours_and_without_livekit(environment, pki, fails, configured):
    """Compose does not know LiveKit yet (CU-100). Call must start there and refuse calls."""
    if not configured:
        for name in ("URL", "PUBLIC_URL", "API_KEY", "API_SECRET_FILE"):
            environment.delenv(f"CIRCLEUP_LIVEKIT_{name}")
    application = app.Application()
    async with application.lifespan(), serve("call-svc", [application.register], pki) as port:
        async with secure_channel("call-svc", client_tls("api-gateway", pki), host="127.0.0.1", port=port) as channel:
            stub = call_pb2_grpc.CallServiceStub(channel)
            token = actor_var.set(signed_actor(pki, str(uuid.uuid4())))
            try:
                with fails("UNAVAILABLE"):
                    await stub.StartCall(c.StartCallRequest(group_id=str(uuid.uuid4()), kind=c.CALL_KIND_AUDIO))
                with fails("NOT_FOUND"):  # needs only the database
                    await stub.LeaveCall(c.LeaveCallRequest(group_id=str(uuid.uuid4()), call_id=str(uuid.uuid4())))
            finally:
                actor_var.reset(token)
        with fails("UNAUTHENTICATED"):
            async with secure_channel("call-svc", client_tls("api-gateway", pki), host="127.0.0.1", port=port) as channel:
                await call_pb2_grpc.CallServiceStub(channel).HandleProviderEvent(c.HandleProviderEventRequest(body=b"{}"))
    assert application._dependencies is None


@pytest.mark.parametrize(("name", "value", "message"), [
    ("CIRCLEUP_DB_HOST", "", "CIRCLEUP_DB_HOST is required"),
    ("CIRCLEUP_LIVEKIT_API_KEY", "", "CIRCLEUP_LIVEKIT_API_KEY is required"),
    ("CIRCLEUP_LIVEKIT_PUBLIC_URL", "ws://x", "must be a wss:// address"),
    ("CIRCLEUP_CALL_RING_SECONDS", "0", "CIRCLEUP_CALL_RING_SECONDS must be within")])
def test_bad_settings_stop_the_process_with_one_line(environment, capsys, name, value, message):
    environment.setenv(name, value)
    # The program sets up logging for the whole process, on a stream that ends with this test.
    environment.setattr(logging.root, "handlers", list(logging.root.handlers))
    with pytest.raises(SystemExit) as info:
        main.main()
    assert info.value.code == 2
    error = capsys.readouterr().err
    assert error.count("\n") == 1 and message in error and SECRET not in error
