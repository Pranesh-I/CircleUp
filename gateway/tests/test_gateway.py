"""CU-018: routing, authentication, errors and health over real mTLS backends."""
from __future__ import annotations

import logging

import pytest

from circleup_gateway.config import GatewaySettings
from circleup_gateway.routes import load_routes
from circleup_grpc import ConfigurationError
from circleup_grpc import client as client_module


async def test_request_reaches_the_owning_service(client, group):
    response = await client.get("/v1/groups/g1", headers={"X-Request-ID": "rid-1"})
    assert response.status_code == 200
    body = response.json()["group"]
    assert body["groupId"] == "g1" and body["version"] == str(2**53 + 1), "64-bit integers survive JSON"
    assert body["status"] == "GROUP_STATUS_UNSPECIFIED" and body["name"] == "", "defaults are explicit"
    assert group.seen == [("a1", "rid-1", None)]
    assert response.headers["cache-control"] == "no-store"


async def test_body_query_status_and_idempotency_key(client, group):
    response = await client.post("/v1/groups", json={"name": "Trip"}, headers={"Idempotency-Key": "k1"})
    assert response.status_code == 201 and response.json()["group"]["name"] == "Trip"
    assert group.seen[0][2] == "k1"
    listed = await client.get("/v1/groups", params={"pageSize": 5, "pageToken": "a+b"})
    assert listed.json()["nextPageToken"] == "5:a+b"


async def test_every_documented_route_is_served(client):
    """Unbuilt or unreachable, but never 404 or 405, and always authenticated."""
    for route in load_routes():
        path = route.path.replace("{", "x").replace("}", "x")
        kwargs = {"json": {}} if route.has_body else {}
        headers = {"Idempotency-Key": "k1"} if route.requires_idempotency_key else {}
        response = await client.request(route.http_method, path, headers=headers, **kwargs)
        assert response.status_code in (200, 201, 202, 501, 503), (route.path, response.text)
        anonymous = await client.request(route.http_method, path, headers={"Authorization": ""})
        assert anonymous.status_code == 401, route.path


@pytest.mark.parametrize("path", ["/v1/groups/g1/expenses", "/v1/groups/g1/settlements"])
async def test_money_writes_need_an_idempotency_key(client, path):
    missing = await client.post(path, json={})
    assert (missing.status_code, missing.json()["error"]["reason"]) == (400, "IDEMPOTENCY_KEY_REQUIRED")
    empty = await client.post(path, json={}, headers={"Idempotency-Key": ""})
    assert empty.status_code == 400
    # Expense is down in this test, so an accepted request fails later.
    accepted = await client.post(path, json={}, headers={"Idempotency-Key": "k1"})
    assert accepted.status_code == 503
    anonymous = await client.post(path, json={}, headers={"Authorization": ""})
    assert anonymous.status_code == 401, "strangers learn nothing about the operation"


@pytest.mark.parametrize(("header", "status", "reason"), [
    ("", 401, "UNAUTHENTICATED"),
    ("Basic good", 401, "UNAUTHENTICATED"),
    ("Bearer ", 401, "UNAUTHENTICATED"),
    ("Bearer good extra", 401, "UNAUTHENTICATED"),
    ("Bearer unknown", 401, "UNAUTHENTICATED"),
    ("Bearer empty", 401, "UNAUTHENTICATED"),
    ("Bearer new", 403, "ACCOUNT_NOT_REGISTERED"),
    ("Bearer suspended", 403, "ACCOUNT_NOT_ACTIVE"),
    ("Bearer no-status", 403, "ACCOUNT_NOT_ACTIVE"),
])
async def test_authentication_fails_closed(client, group, header, status, reason):
    response = await client.get("/v1/groups/g1", headers={"Authorization": header})
    assert (response.status_code, response.json()["error"]["reason"]) == (status, reason)
    assert ("www-authenticate" in response.headers) == (status == 401)
    assert not group.seen


async def test_unregistered_subject_can_only_register(client):
    response = await client.post("/v1/accounts", json={"displayName": "Ann"}, headers={"Authorization": "Bearer new"})
    assert response.status_code == 201 and response.json()["account"]["displayName"] == "Ann/s2"


async def test_client_cannot_choose_the_actor(client, group):
    await client.get("/v1/groups/g1", headers={"circleup-actor-id": "victim", "circleup-actor-subject": "victim"})
    assert group.seen[0][0] == "a1"


@pytest.mark.parametrize(("method", "path", "kwargs", "status"), [
    ("POST", "/v1/groups", {"content": b"{", "headers": {"Content-Type": "application/json"}}, 400),
    ("POST", "/v1/groups", {"content": b'{"name": NaN}', "headers": {"Content-Type": "application/json"}}, 400),
    ("POST", "/v1/groups", {"content": b"[" * 100_000, "headers": {"Content-Type": "application/json"}}, 400),
    ("POST", "/v1/groups", {"json": ["x"]}, 400),
    ("POST", "/v1/groups", {"json": {"name": 5}}, 400),
    ("POST", "/v1/groups", {"json": {"nope": 1}}, 400),
    ("POST", "/v1/groups?name=x", {"json": {}}, 400),
    ("POST", "/v1/groups", {"content": b"name=x"}, 415),
    ("POST", "/v1/groups", {"json": {"name": "x" * (1024 * 1024)}}, 413),
    ("PATCH", "/v1/groups/g1", {"json": {"groupId": "g2"}}, 400),
    ("GET", "/v1/groups?pageSize=x", {}, 400),
    ("GET", "/v1/groups?pageSize=1&pageSize=2", {}, 400),
    ("GET", "/v1/groups?nope=1", {}, 400),
    ("GET", "/v1/groups/g1", {"headers": {"Idempotency-Key": "bad key"}}, 400),
    ("GET", "/v1/nothing", {}, 404),
    ("PUT", "/v1/groups", {"json": {}}, 405),
])
async def test_bad_requests_share_one_error_format(client, group, method, path, kwargs, status):
    response = await client.request(method, path, **kwargs)
    assert response.status_code == status, response.text
    assert set(response.json()["error"]) == {"code", "reason", "message", "requestId"}
    assert response.json()["error"]["requestId"] == response.headers["x-request-id"]
    assert not group.seen


async def test_service_errors_keep_their_reason_and_hide_internals(client):
    known = await client.get("/v1/groups/abort")
    assert known.status_code == 422
    assert known.json()["error"]["reason"] == "GROUP_NOT_ACTIVE"
    assert known.json()["error"]["message"] == "The group is not active"
    crash = await client.get("/v1/groups/crash")
    assert crash.status_code == 500 and "secret" not in crash.text
    down = await client.get("/v1/groups/g1/photos")
    assert (down.status_code, down.json()["error"]["reason"]) == (503, "UNAVAILABLE")
    assert "127.0.0.1" not in down.text
    unbuilt = await client.get("/v1/invitations")
    assert (unbuilt.status_code, unbuilt.json()["error"]["reason"]) == (501, "NOT_IMPLEMENTED")


async def test_slow_service_times_out(client, monkeypatch):
    monkeypatch.setattr(client_module, "DEFAULT_TIMEOUT_SECONDS", 0.3)
    response = await client.get("/v1/groups/slow")
    assert (response.status_code, response.json()["error"]["reason"]) == (504, "DEADLINE_EXCEEDED")


async def test_liveness_ignores_backends_and_readiness_reports_them(app, client):
    assert (await client.get("/healthz", headers={"Authorization": ""})).json() == {"status": "ok"}
    ready = await client.get("/readyz")
    assert ready.status_code == 200 and ready.json()["status"] == "degraded"
    assert {name for name, up in ready.json()["services"].items() if up} == {"identity-svc", "group-svc"}


async def test_not_ready_without_a_required_service(pki):
    import httpx

    from circleup_gateway.app import create_app
    from circleup_gateway.backends import Backends
    from circleup_grpc import secure_channel
    from circleup_grpc.testing import client_tls

    backends = Backends(lambda s: secure_channel(s, client_tls("api-gateway", pki), host="127.0.0.1", port=1))
    app = create_app(GatewaySettings(), backends)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app), base_url="https://test") as client:
        ready = await client.get("/readyz")
        assert ready.status_code == 503 and ready.json()["status"] == "unavailable"
        assert (await client.get("/healthz")).status_code == 200
        denied = await client.get("/v1/groups/g1", headers={"Authorization": "Bearer good"})
        assert denied.status_code == 503, "no Identity means no access"
    await backends.close()


async def test_access_log_has_no_identifiers_or_tokens(client, caplog):
    with caplog.at_level(logging.INFO):
        await client.get("/v1/groups/private-id", params={}, headers={"Authorization": "Bearer good"})
    record = next(r for r in caplog.records if r.name == "circleup_gateway.access")
    assert record.http_route == "/v1/groups/{groupId}" and record.http_status == 200
    assert "private-id" not in str(record.__dict__) and "Bearer" not in str(record.__dict__)


def test_settings():
    assert GatewaySettings.from_env({}).required_services == {"identity-svc", "group-svc"}
    with pytest.raises(ConfigurationError, match="unknown required"):
        GatewaySettings.from_env({"CIRCLEUP_GATEWAY_REQUIRED_SERVICES": "policy-svc"})
    with pytest.raises(ConfigurationError, match="integer"):
        GatewaySettings.from_env({"CIRCLEUP_GATEWAY_MAX_BODY_BYTES": "x"})
