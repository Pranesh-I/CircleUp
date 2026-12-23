"""CU-019: deadlines, bounded retries, context propagation and tracing."""
from __future__ import annotations

import asyncio
import json
import logging
import time
from contextlib import asynccontextmanager

import grpc
import pytest
from opentelemetry import trace
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter

from circleup.expense.v1 import expense_pb2, expense_pb2_grpc
from circleup.group.v1 import group_pb2, group_pb2_grpc
from circleup.location.v1 import location_pb2, location_pb2_grpc
from circleup_grpc import Actor, GrpcService, NotFound, Unavailable, current_actor, error_reason, secure_channel
from circleup_grpc import client as client_module
from circleup_grpc.context import actor_var
from circleup_grpc.observability import JsonFormatter, request_id_var
from circleup_grpc.registry import SERVICE_PORTS
from circleup_grpc.testing import client_tls, serve, signed_actor

#: gRPC rounds the timeout it sends up slightly, so the server can see a little more.
ROUNDING = 0.1
spans = InMemorySpanExporter()


@pytest.fixture(scope="module", autouse=True)
def provider():
    created = TracerProvider()
    created.add_span_processor(SimpleSpanProcessor(spans))
    trace.set_tracer_provider(created)


class Group(group_pb2_grpc.GroupServiceServicer):
    def __init__(self):
        self.calls, self.failures, self.remaining, self.seen = 0, 0, None, None

    async def GetGroup(self, request, context):
        self.calls += 1
        self.remaining = context.time_remaining()
        if request.group_id == "missing":
            raise NotFound("Group not found")
        if self.calls <= self.failures:
            raise Unavailable("Database restarting")
        return group_pb2.GetGroupResponse()

    async def Authorize(self, request, context):
        self.remaining = context.time_remaining()
        self.seen = (request_id_var.get(), current_actor(), trace.get_current_span().get_span_context().trace_id)
        if request.group_id == "slow":
            await asyncio.sleep(10)
        return group_pb2.AuthorizeResponse(allowed=True)

    async def CreateGroup(self, request, context):
        self.calls += 1
        raise Unavailable("Database restarting")


@pytest.fixture
def handler():
    return Group()


@pytest.fixture
async def stub(pki, handler):
    register = [lambda s: group_pb2_grpc.add_GroupServiceServicer_to_server(handler, s)]
    async with serve("group-svc", register, pki) as port:
        async with secure_channel("group-svc", client_tls("api-gateway", pki), host="127.0.0.1", port=port) as channel:
            yield group_pb2_grpc.GroupServiceStub(channel)


@pytest.fixture(autouse=True)
def signed_in(pki):
    """Public methods need a user. Fixtures share the test's context."""
    token = actor_var.set(signed_actor(pki, "a1", "s1"))
    yield
    try:
        actor_var.reset(token)
    except ValueError:
        actor_var.set(None)


async def test_every_unary_call_has_a_deadline(stub, handler):
    await stub.GetGroup(group_pb2.GetGroupRequest())
    assert 0 < handler.remaining <= client_module.DEFAULT_TIMEOUT_SECONDS + ROUNDING
    await stub.GetGroup(group_pb2.GetGroupRequest(), timeout=1)
    assert 0 < handler.remaining <= 1 + ROUNDING


async def test_reads_are_retried_until_they_succeed(stub, handler):
    handler.failures = 2
    await stub.GetGroup(group_pb2.GetGroupRequest())
    assert handler.calls == 3


async def test_retries_are_bounded(stub, handler):
    handler.failures = 100
    with pytest.raises(grpc.aio.AioRpcError) as info:
        await stub.GetGroup(group_pb2.GetGroupRequest())
    assert info.value.code() == grpc.StatusCode.UNAVAILABLE and error_reason(info.value) == "UNAVAILABLE"
    assert handler.calls == client_module.MAX_ATTEMPTS == 3


async def test_retries_stay_inside_the_deadline(stub, handler):
    handler.failures = 100
    started = time.monotonic()
    with pytest.raises(grpc.aio.AioRpcError):
        await stub.GetGroup(group_pb2.GetGroupRequest(), timeout=0.05)
    assert time.monotonic() - started < 1


async def test_writes_and_definite_failures_are_not_retried(stub, handler):
    with pytest.raises(grpc.aio.AioRpcError) as info:
        await stub.CreateGroup(group_pb2.CreateGroupRequest())
    assert info.value.code() == grpc.StatusCode.UNAVAILABLE and handler.calls == 1
    with pytest.raises(grpc.aio.AioRpcError) as info:
        await stub.GetGroup(group_pb2.GetGroupRequest(group_id="missing"))
    assert info.value.code() == grpc.StatusCode.NOT_FOUND and handler.calls == 2


@pytest.mark.parametrize("service", SERVICE_PORTS)
def test_retry_policy_names_only_side_effect_free_methods(service):
    config = json.loads(client_module.retry_config(service))
    for entry in config["methodConfig"]:
        assert entry["retryPolicy"]["maxAttempts"] == 3
        assert entry["retryPolicy"]["retryableStatusCodes"] == ["UNAVAILABLE"]
        for name in entry["name"]:
            assert name["method"].startswith(("Get", "List", "BatchGet", "Admin", "Check", "Resolve", "Authorize"))
            assert name["method"] != "ResolveReport" and name["method"] != "ResolveInvitation"


async def test_context_and_deadline_cross_two_services(pki, stub, handler):
    group_stub = stub

    class Expense(expense_pb2_grpc.ExpenseServiceServicer):
        async def GetBalances(self, request, context):
            await group_stub.Authorize(group_pb2.AuthorizeRequest(group_id=request.group_id))
            return expense_pb2.GetBalancesResponse()

    register = [lambda s: expense_pb2_grpc.add_ExpenseServiceServicer_to_server(Expense(), s)]
    async with serve("expense-svc", register, pki) as port:
        async with secure_channel("expense-svc", client_tls("api-gateway", pki), host="127.0.0.1", port=port) as channel:
            expense = expense_pb2_grpc.ExpenseServiceStub(channel)
            spans.clear()
            request_id_var.set("rid-42")
            with trace.get_tracer("test").start_as_current_span("root") as root:
                await expense.GetBalances(expense_pb2.GetBalancesRequest(), timeout=2)
            trace_id = root.get_span_context().trace_id
            assert handler.seen == ("rid-42", Actor("a1", "s1"), trace_id)
            assert 0 < handler.remaining <= 2 + ROUNDING, "nested call inherits the shorter outer deadline"
            await asyncio.sleep(0.05)
            finished = {(s.name, s.kind.name): s for s in spans.get_finished_spans()}
            assert {s.context.trace_id for s in finished.values()} == {trace_id}
            chain = [finished[key] for key in (
                ("circleup.group.v1.GroupService/Authorize", "SERVER"), ("circleup.group.v1.GroupService/Authorize", "CLIENT"),
                ("circleup.expense.v1.ExpenseService/GetBalances", "SERVER"),
                ("circleup.expense.v1.ExpenseService/GetBalances", "CLIENT"), ("root", "INTERNAL"))]
            for child, parent in zip(chain, chain[1:], strict=False):
                assert child.parent.span_id == parent.context.span_id

            started = time.monotonic()
            with pytest.raises(grpc.aio.AioRpcError) as info:
                await expense.GetBalances(expense_pb2.GetBalancesRequest(group_id="slow"), timeout=0.5)
            assert info.value.code() == grpc.StatusCode.DEADLINE_EXCEEDED and time.monotonic() - started < 2


async def test_streams_propagate_context_without_a_default_deadline(pki):
    seen = {}

    class Location(location_pb2_grpc.LocationServiceServicer):
        async def WatchLiveLocations(self, request, context):
            seen.update(actor=current_actor(), remaining=context.time_remaining())
            yield location_pb2.WatchLiveLocationsResponse(ended_session_id="x")

    register = [lambda s: location_pb2_grpc.add_LocationServiceServicer_to_server(Location(), s)]
    async with serve("location-svc", register, pki) as port:
        async with secure_channel("location-svc", client_tls("api-gateway", pki), host="127.0.0.1", port=port) as channel:
            stream = location_pb2_grpc.LocationServiceStub(channel).WatchLiveLocations(
                location_pb2.WatchLiveLocationsRequest())
            assert [item.ended_session_id async for item in stream] == ["x"]
    assert seen["actor"] == Actor("a1", "s1") and (seen["remaining"] is None or seen["remaining"] > 3600)


async def test_channel_rejects_another_services_certificate(pki, handler):
    register = [lambda s: group_pb2_grpc.add_GroupServiceServicer_to_server(handler, s)]
    async with serve("group-svc", register, pki) as port:
        async with secure_channel("expense-svc", client_tls("api-gateway", pki), host="127.0.0.1", port=port) as channel:
            with pytest.raises(grpc.aio.AioRpcError) as info:
                await group_pb2_grpc.GroupServiceStub(channel).GetGroup(group_pb2.GetGroupRequest(), timeout=2)
    assert info.value.code() in (grpc.StatusCode.UNAVAILABLE, grpc.StatusCode.DEADLINE_EXCEEDED) and not handler.calls


@pytest.mark.parametrize(("workload", "method", "allowed"), [
    ("api-gateway", "GetGroup", True),
    ("media-svc", "GetGroup", False),
    ("media-svc", "Authorize", True),
    ("media-svc", "GetRegistrationRules", False),
    ("api-gateway", "GetRegistrationRules", False),
    ("expense-svc", "AuthorizeReportedPhoto", False),
])
async def test_each_method_accepts_only_its_declared_callers(pki, handler, workload, method, allowed):
    """All of these workloads are on group-svc's allowlist; the contract narrows it per method."""
    register = [lambda s: group_pb2_grpc.add_GroupServiceServicer_to_server(handler, s)]
    request = group_pb2.DESCRIPTOR.message_types_by_name[f"{method}Request"]._concrete_class()
    async with serve("group-svc", register, pki) as port:
        async with secure_channel("group-svc", client_tls(workload, pki), host="127.0.0.1", port=port) as channel:
            call = getattr(group_pb2_grpc.GroupServiceStub(channel), method)
            if allowed:
                await call(request)
                return
            with pytest.raises(grpc.aio.AioRpcError) as info:
                await call(request)
    assert info.value.code() == grpc.StatusCode.PERMISSION_DENIED and error_reason(info.value) == "PEER_NOT_AUTHORIZED"
    assert not handler.calls


def test_logs_carry_the_trace_id():
    record = logging.LogRecord("x", logging.INFO, "f", 1, "hello", None, None)
    with trace.get_tracer("test").start_as_current_span("s") as span:
        entry = json.loads(JsonFormatter("group-svc").format(record))
    assert entry["trace_id"] == f"{span.get_span_context().trace_id:032x}" and len(entry["span_id"]) == 16
    assert "trace_id" not in json.loads(JsonFormatter("group-svc").format(record))


@pytest.mark.parametrize("endpoint", [None, "http://collector.invalid:4317"])
def test_export_is_off_unless_configured(monkeypatch, endpoint):
    from circleup_grpc import tracing

    installed = []
    monkeypatch.setattr(tracing.trace, "set_tracer_provider", installed.append)
    monkeypatch.delenv("OTEL_EXPORTER_OTLP_ENDPOINT", raising=False)
    if endpoint:
        monkeypatch.setenv("OTEL_EXPORTER_OTLP_ENDPOINT", endpoint)
    tracing.configure_tracing("group-svc")
    assert bool(installed[0]._active_span_processor._span_processors) == bool(endpoint)


async def test_lifespan_surrounds_serving(settings):
    events = []

    @asynccontextmanager
    async def lifespan():
        events.append("open")
        yield
        events.append("close")

    service = GrpcService(settings, lifespan=lifespan)
    task = asyncio.create_task(service.serve())
    while service.port is None:
        await asyncio.sleep(0.01)
    assert events == ["open"]
    await service.stop(0)
    await asyncio.wait_for(task, 5)
    assert events == ["open", "close"]
