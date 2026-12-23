"""End-to-end tests over real mTLS sockets on 127.0.0.1."""
from __future__ import annotations

import asyncio
import json
import logging

import grpc
import pytest
from grpc_health.v1 import health_pb2, health_pb2_grpc

from circleup_grpc import GrpcService, error_reason
from circleup_grpc.observability import JsonFormatter

from .probe_service import method, register_probe

TIMEOUT = 5


async def call(channel, name: str, payload: bytes, **kwargs):
    return await channel.unary_unary(method(name))(payload, timeout=TIMEOUT, **kwargs)


async def health(channel, service: str = "") -> str:
    stub = health_pb2_grpc.HealthStub(channel)
    response = await stub.Check(health_pb2.HealthCheckRequest(service=service), timeout=TIMEOUT)
    return health_pb2.HealthCheckResponse.ServingStatus.Name(response.status)


# --- transport and workload authorization ---------------------------------


async def test_allowlisted_peer_succeeds_and_gets_request_id(channel_for):
    rpc = channel_for("api-gateway").unary_unary(method("Echo"))
    call_ = rpc(b"hello", timeout=TIMEOUT, metadata=(("x-request-id", "req-123"),))
    assert await call_ == b"hello"
    assert ("x-request-id", "req-123") in tuple(await call_.trailing_metadata())


@pytest.mark.parametrize("supplied", ["bad id with spaces", "x" * 129, "<script>"])
async def test_malformed_request_id_is_replaced(channel_for, supplied):
    rpc = channel_for().unary_unary(method("Echo"))
    call_ = rpc(b"x", timeout=TIMEOUT, metadata=(("x-request-id", supplied),))
    await call_
    request_id = dict(await call_.trailing_metadata())["x-request-id"]
    assert request_id != supplied and len(request_id) == 32


async def test_second_allowlisted_peer_succeeds(channel_for):
    assert await call(channel_for("location-worker"), "Echo", b"ok") == b"ok"


async def test_ca_trusted_but_unlisted_workload_denied(channel_for):
    with pytest.raises(grpc.aio.AioRpcError) as info:
        await call(channel_for("expense-svc"), "Echo", b"x")
    assert info.value.code() == grpc.StatusCode.PERMISSION_DENIED
    assert error_reason(info.value) == "PEER_NOT_AUTHORIZED"


async def test_certificate_without_workload_uri_unauthenticated(channel_for):
    with pytest.raises(grpc.aio.AioRpcError) as info:
        await call(channel_for("no-uri"), "Echo", b"x")
    assert info.value.code() == grpc.StatusCode.UNAUTHENTICATED
    assert error_reason(info.value) == "PEER_IDENTITY_MISSING"


async def test_foreign_trust_domain_uri_rejected(channel_for):
    with pytest.raises(grpc.aio.AioRpcError) as info:
        await call(channel_for("foreign-domain"), "Echo", b"x")
    assert info.value.code() == grpc.StatusCode.UNAUTHENTICATED


@pytest.mark.parametrize("identity", ["untrusted-client", "untrusted-server"])
async def test_untrusted_certificates_fail_handshake(channel_for, identity):
    with pytest.raises(grpc.aio.AioRpcError) as info:
        await call(channel_for(identity), "Echo", b"x")
    assert info.value.code() == grpc.StatusCode.UNAVAILABLE


async def test_wrong_server_name_rejected(channel_for):
    with pytest.raises(grpc.aio.AioRpcError) as info:
        await call(channel_for(server_name="identity-svc"), "Echo", b"x")
    assert info.value.code() == grpc.StatusCode.UNAVAILABLE


async def test_missing_client_certificate_rejected(pki, server):
    tls_ca = (pki["api-gateway"] / "ca.crt").read_bytes()
    credentials = grpc.ssl_channel_credentials(root_certificates=tls_ca)
    async with grpc.aio.secure_channel(
        f"127.0.0.1:{server.port}", credentials, options=[("grpc.ssl_target_name_override", "group-svc")]
    ) as channel:
        with pytest.raises(grpc.aio.AioRpcError) as info:
            await call(channel, "Echo", b"x")
    assert info.value.code() == grpc.StatusCode.UNAVAILABLE


async def test_plaintext_rejected(channel_for):
    with pytest.raises(grpc.aio.AioRpcError) as info:
        await call(channel_for(plaintext=True), "Echo", b"x")
    assert info.value.code() == grpc.StatusCode.UNAVAILABLE


async def test_unknown_method_unimplemented(channel_for):
    with pytest.raises(grpc.aio.AioRpcError) as info:
        await channel_for().unary_unary("/circleup.test.v1.Probe/Nope")(b"", timeout=TIMEOUT)
    assert info.value.code() == grpc.StatusCode.UNIMPLEMENTED


# --- health ----------------------------------------------------------------


async def test_health_serving_for_server_service_and_registered_names(channel_for):
    channel = channel_for()
    assert await health(channel) == "SERVING"
    assert await health(channel, "group-svc") == "SERVING"
    assert await health(channel, "circleup.test.v1.Probe") == "SERVING"


async def test_health_open_to_any_ca_verified_workload(channel_for):
    # The service's own identity is not a domain caller but may probe health.
    assert await health(channel_for("group-svc")) == "SERVING"
    assert await health(channel_for("expense-svc")) == "SERVING"


async def test_health_unknown_service_not_found(channel_for):
    with pytest.raises(grpc.aio.AioRpcError) as info:
        await health(channel_for(), "circleup.unknown.v1.Nope")
    assert info.value.code() == grpc.StatusCode.NOT_FOUND


async def test_graceful_shutdown_reports_not_serving_and_drains(settings, pki):
    service = GrpcService(settings, [register_probe])
    await service.start()
    tls = (pki["api-gateway"] / "ca.crt").read_bytes()
    credentials = grpc.ssl_channel_credentials(
        tls,
        (pki["api-gateway"] / "tls.key").read_bytes(),
        (pki["api-gateway"] / "tls.crt").read_bytes(),
    )
    async with grpc.aio.secure_channel(
        f"127.0.0.1:{service.port}", credentials, options=[("grpc.ssl_target_name_override", "group-svc")]
    ) as channel:
        stub = health_pb2_grpc.HealthStub(channel)
        watch = stub.Watch(health_pb2.HealthCheckRequest(service=""), timeout=TIMEOUT)
        assert (await watch.read()).status == health_pb2.HealthCheckResponse.SERVING
        in_flight = asyncio.ensure_future(call(channel, "Slow", b"0.5"))
        await asyncio.sleep(0.1)
        stopping = asyncio.ensure_future(service.stop(grace=2))
        assert (await watch.read()).status == health_pb2.HealthCheckResponse.NOT_SERVING
        assert await in_flight == b"done"  # drained within grace
        await stopping
    await asyncio.wait_for(service.wait_for_termination(), 1)


# --- error handling ----------------------------------------------------------


@pytest.mark.parametrize(
    ("payload", "code", "reason", "message"),
    [
        (b"invalid", grpc.StatusCode.INVALID_ARGUMENT, "AMOUNT_NOT_POSITIVE", "Amount must be positive"),
        (b"not-found", grpc.StatusCode.NOT_FOUND, "NOT_FOUND", "Group not found"),
        (b"conflict", grpc.StatusCode.ABORTED, "CONFLICT", "Stale revision"),
        (b"exhausted", grpc.StatusCode.RESOURCE_EXHAUSTED, "STORAGE_QUOTA_EXCEEDED", "Storage quota reached"),
    ],
)
async def test_service_errors_map_to_status(channel_for, payload, code, reason, message):
    with pytest.raises(grpc.aio.AioRpcError) as info:
        await call(channel_for(), "Fail", payload, metadata=(("x-request-id", "r-1"),))
    error = info.value
    assert error.code() == code
    assert error_reason(error) == reason
    assert error.details() == f"{message} (request_id=r-1)"
    assert ("x-request-id", "r-1") in tuple(error.trailing_metadata())


async def completed_record(caplog):
    """The server writes this line just after the client gets its reply, so wait for it."""
    async with asyncio.timeout(5):
        while not (found := [r for r in caplog.records if r.getMessage() == "rpc completed"]):
            await asyncio.sleep(0.01)
    return found[-1]


async def test_unexpected_exception_is_generic_internal_and_logged(channel_for, caplog):
    caplog.set_level(logging.INFO, logger="circleup_grpc")
    with pytest.raises(grpc.aio.AioRpcError) as info:
        await call(channel_for(), "Fail", b"boom", metadata=(("x-request-id", "r-2"),))
    error = info.value
    assert error.code() == grpc.StatusCode.INTERNAL
    assert error.details() == "Internal error (request_id=r-2)"
    assert "hunter2" not in error.details() and "RuntimeError" not in error.details()
    assert error_reason(error) == "INTERNAL"
    failures = [r for r in caplog.records if r.getMessage() == "unhandled exception in RPC handler"]
    assert failures and failures[0].exc_info[0] is RuntimeError
    assert (await completed_record(caplog)).grpc_code == "INTERNAL"


async def test_explicit_abort_passes_through(channel_for):
    with pytest.raises(grpc.aio.AioRpcError) as info:
        await call(channel_for(), "Fail", b"abort")
    assert info.value.code() == grpc.StatusCode.OUT_OF_RANGE
    assert info.value.details() == "explicit abort"


async def test_streaming_success_and_mid_stream_error(channel_for):
    channel = channel_for()
    items = [item async for item in channel.unary_stream(method("Stream"))(b"", timeout=TIMEOUT)]
    assert items == [b"\x00", b"\x01", b"\x02"]
    received = []
    with pytest.raises(grpc.aio.AioRpcError) as info:
        async for item in channel.unary_stream(method("Stream"))(b"fail", timeout=TIMEOUT):
            received.append(item)
    assert received == [b"\x00", b"\x01", b"\x02"]
    assert info.value.code() == grpc.StatusCode.UNAVAILABLE
    assert error_reason(info.value) == "UNAVAILABLE"


async def test_client_deadline_exceeded(channel_for):
    with pytest.raises(grpc.aio.AioRpcError) as info:
        await channel_for().unary_unary(method("Slow"))(b"2", timeout=0.2)
    assert info.value.code() == grpc.StatusCode.DEADLINE_EXCEEDED


async def test_access_log_is_structured_and_payload_free(channel_for, caplog):
    caplog.set_level(logging.INFO, logger="circleup_grpc")
    await call(channel_for(), "Echo", b"secret-payload", metadata=(("x-request-id", "log-1"),))
    record = await completed_record(caplog)
    line = JsonFormatter("group-svc").format(record)
    entry = json.loads(line)
    assert entry["service"] == "group-svc"
    assert entry["rpc_method"] == method("Echo")
    assert entry["grpc_code"] == "OK"
    assert entry["peer_workload"] == "api-gateway"
    assert isinstance(entry["duration_ms"], float)
    assert "secret-payload" not in line


async def test_a_required_idempotency_key_is_enforced_by_the_service_too(pki):
    """The gateway checks it first, but a service must not depend on that."""
    from circleup.expense.v1 import expense_pb2, expense_pb2_grpc
    from circleup_grpc.client import secure_channel
    from circleup_grpc.context import actor_var
    from circleup_grpc.testing import client_tls, serve, signed_actor

    actor_var.set(signed_actor(pki, "a1"))

    class Expense(expense_pb2_grpc.ExpenseServiceServicer):
        async def CreateExpense(self, request, context):
            return expense_pb2.CreateExpenseResponse()

        async def GetBalances(self, request, context):
            return expense_pb2.GetBalancesResponse()

    register = [lambda s: expense_pb2_grpc.add_ExpenseServiceServicer_to_server(Expense(), s)]
    async with serve("expense-svc", register, pki) as port:
        async with secure_channel("expense-svc", client_tls("api-gateway", pki), host="127.0.0.1", port=port) as channel:
            stub = expense_pb2_grpc.ExpenseServiceStub(channel)
            for metadata in ((), (("circleup-idempotency-key", "not valid"),)):
                with pytest.raises(grpc.aio.AioRpcError) as info:
                    await stub.CreateExpense(expense_pb2.CreateExpenseRequest(), metadata=metadata, timeout=TIMEOUT)
                assert info.value.code() == grpc.StatusCode.INVALID_ARGUMENT
                assert error_reason(info.value) == "IDEMPOTENCY_KEY_REQUIRED"
            key = (("circleup-idempotency-key", "k1"),)
            await stub.CreateExpense(expense_pb2.CreateExpenseRequest(), metadata=key, timeout=TIMEOUT)
            await stub.GetBalances(expense_pb2.GetBalancesRequest(), timeout=TIMEOUT)
