"""Test-only generic service using raw bytes, so tests need no generated stubs."""
from __future__ import annotations

import asyncio

import grpc
from grpc import aio

from circleup_grpc import errors

SERVICE = "circleup.test.v1.Probe"

_ERRORS = {
    b"invalid": errors.InvalidArgument("Amount must be positive", reason="AMOUNT_NOT_POSITIVE"),
    b"not-found": errors.NotFound("Group not found"),
    b"conflict": errors.Conflict("Stale revision"),
    b"exhausted": errors.ResourceExhausted("Storage quota reached", reason="STORAGE_QUOTA_EXCEEDED"),
}


async def echo(request: bytes, context: aio.ServicerContext) -> bytes:
    return request


async def fail(request: bytes, context: aio.ServicerContext) -> bytes:
    if request in _ERRORS:
        raise _ERRORS[request]
    if request == b"abort":
        await context.abort(grpc.StatusCode.OUT_OF_RANGE, "explicit abort")
    raise RuntimeError("database password=hunter2 leaked in exception text")


async def stream(request: bytes, context: aio.ServicerContext):
    for index in range(3):
        yield bytes([index])
    if request == b"fail":
        raise errors.Unavailable("Downstream unavailable")


async def slow(request: bytes, context: aio.ServicerContext) -> bytes:
    await asyncio.sleep(float(request.decode()))
    return b"done"


def register_probe(server: aio.Server) -> None:
    server.add_generic_rpc_handlers(
        (
            grpc.method_handlers_generic_handler(
                SERVICE,
                {
                    "Echo": grpc.unary_unary_rpc_method_handler(echo),
                    "Fail": grpc.unary_unary_rpc_method_handler(fail),
                    "Stream": grpc.unary_stream_rpc_method_handler(stream),
                    "Slow": grpc.unary_unary_rpc_method_handler(slow),
                },
            ),
        )
    )


def method(name: str) -> str:
    return f"/{SERVICE}/{name}"
