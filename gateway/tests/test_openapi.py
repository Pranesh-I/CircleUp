"""CU-017: route table, OpenAPI document and request IDs."""
from __future__ import annotations

import json
import re
from pathlib import Path

import httpx
import pytest
from google.protobuf import json_format
from starlette.applications import Starlette
from starlette.responses import JSONResponse
from starlette.routing import Route as HttpEndpoint

from circleup.common.v1 import options_pb2
from circleup_gateway.errors import unhandled
from circleup_gateway.request_id import RequestIdMiddleware
from circleup_gateway.routes import load_routes
from circleup_grpc.observability import request_id_var
from circleup_grpc.registry import SERVICE_PORTS

DOCUMENT = json.loads((Path(__file__).resolve().parents[1] / "openapi/openapi.v1.json").read_text(encoding="utf-8"))
ROUTES = load_routes()
OPERATIONS = {(m.upper(), p): op for p, item in DOCUMENT["paths"].items() for m, op in item.items()}


def test_every_public_rpc_is_documented_exactly_once():
    assert {(r.http_method, r.path) for r in ROUTES} == set(OPERATIONS)
    assert {r.service for r in ROUTES} == set(SERVICE_PORTS)
    ids = [op["operationId"] for op in OPERATIONS.values()]
    assert len(ids) == len(set(ids)) == len(ROUTES)


def test_internal_rpcs_are_not_routed():
    text = json.dumps(DOCUMENT)
    internal = [m for r in ROUTES for m in r.rpc.containing_service.methods
                if not m.GetOptions().HasExtension(options_pb2.http)]
    assert {"Authorize", "ResolvePrincipal", "SendNotification", "RevokeSharing"} <= {m.name for m in internal}
    for method in internal:
        assert method.input_type.name not in text and method.output_type.name not in text
        assert not re.search(rf"\b{method.name}\b", text), f"a public comment names {method.name}"


def test_events_and_caller_lists_stay_private():
    text = json.dumps(DOCUMENT)
    for name in ("DomainEvent", "AccountDeleted\"", "AccountDataErased", "AuditRecorded\"", "AuthorizeReportedPhoto"):
        assert name not in text


def test_idempotency_key_is_required_exactly_where_the_contract_says():
    required = set()
    for key, operation in OPERATIONS.items():
        parameters = [p["$ref"].rsplit("/", 1)[1] for p in operation["parameters"] if "$ref" in p]
        assert sum("IdempotencyKey" in p for p in parameters) == (key[0] != "GET"), key
        if "RequiredIdempotencyKey" in parameters:
            required.add(operation["operationId"])
    assert required == {"createExpense", "proposeSettlement", "sendChatMessage"}
    header = DOCUMENT["components"]["parameters"]["RequiredIdempotencyKey"]
    assert header["name"] == "Idempotency-Key" and header["required"] is True
    assert "required" not in DOCUMENT["components"]["parameters"]["IdempotencyKey"]


def test_moderation_and_invitation_routes_are_public():
    assert {("POST", "/v1/admin/reports/{reportId}/photo/view"), ("POST", "/v1/admin/reports/{reportId}/photo/delete"),
            ("GET", "/v1/organization-invitations"), ("POST", "/v1/organization-invitations/accept"),
            ("POST", "/v1/organization-invitations/decline"),
            ("POST", "/v1/groups/{groupId}/events/{eventId}/call-or-notify")} <= set(OPERATIONS)


def test_all_references_resolve_and_only_registration_allows_unregistered():
    def refs(node):
        if isinstance(node, dict):
            for key, value in node.items():
                yield from [value] if key == "$ref" else refs(value)
        elif isinstance(node, list):
            for value in node:
                yield from refs(value)

    for ref in set(refs(DOCUMENT)):
        node = DOCUMENT
        for part in ref.removeprefix("#/").split("/"):
            node = node[part]
    assert [r.rpc.name for r in ROUTES if r.allows_unregistered] == ["RegisterAccount"]


def test_schema_matches_the_json_mapping():
    schemas = DOCUMENT["components"]["schemas"]
    assert schemas["Expense"]["properties"]["amountMinor"] == {"type": "string", "format": "int64"}
    assert "groupId" not in schemas["CreateExpenseBody"]["properties"], "path parameters are not repeated in the body"
    for route in ROUTES:
        empty = json_format.MessageToDict(route.response_class(), always_print_fields_with_no_presence=True)
        schema = schemas[route.rpc.output_type.name]
        assert set(schema.get("required", [])) == set(empty), route.operation_id


def test_literal_segments_are_matched_before_parameters():
    order = [r.path for r in ROUTES]
    for index, path in enumerate(order):
        for later in order[index + 1:]:
            a, b = path.split("/"), later.split("/")
            shadows = len(a) == len(b) and a != b and all(x == y or x.startswith("{") for x, y in zip(a, b, strict=True))
            assert not shadows, f"{path} hides {later}"


@pytest.fixture
async def client():
    async def ok(request):
        return JSONResponse({"seen": request_id_var.get()})

    async def boom(request):
        raise RuntimeError("password=hunter2")

    endpoints = [HttpEndpoint("/ok", ok), HttpEndpoint("/boom", boom)]
    app = RequestIdMiddleware(Starlette(routes=endpoints, exception_handlers={Exception: unhandled}))
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app), base_url="https://test") as c:
        yield c


async def test_well_formed_request_id_is_kept(client):
    response = await client.get("/ok", headers={"X-Request-ID": "abc-1.2_3"})
    assert response.headers["x-request-id"] == response.json()["seen"] == "abc-1.2_3"
    assert request_id_var.get() is None


@pytest.mark.parametrize("bad", ["", "has space", "x" * 129, "a;b", "a\tb"])
async def test_other_request_ids_are_replaced(client, bad):
    response = await client.get("/ok", headers={"X-Request-ID": bad})
    assert len(response.headers["x-request-id"]) == 32 and response.headers["x-request-id"] != bad


async def test_errors_carry_the_request_id_and_no_detail(client):
    missing = await client.get("/none")
    assert missing.status_code == 404 and missing.headers["x-request-id"]
    failed = await client.get("/boom", headers={"X-Request-ID": "trace-me"})
    assert failed.status_code == 500 and failed.headers["x-request-id"] == "trace-me"
    assert failed.json() == {"error": {"code": "INTERNAL", "reason": "INTERNAL", "message": "Internal error",
                                       "requestId": "trace-me"}}
