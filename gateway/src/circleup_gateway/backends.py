"""One mTLS channel per domain service, opened lazily and shared by all requests."""
from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator, Callable

import grpc
from google.protobuf.message import Message
from grpc import aio
from grpc_health.v1 import health_pb2, health_pb2_grpc

from circleup_grpc import DEFAULT_TIMEOUT_SECONDS, SERVICE_PORTS, outgoing_metadata

HEALTH_TIMEOUT_SECONDS = 2.0


class Backends:
    def __init__(self, open_channel: Callable[[str], aio.Channel]) -> None:
        self._open = open_channel
        self._channels: dict[str, aio.Channel] = {}

    def channel(self, service: str) -> aio.Channel:
        """Channel for a generated stub, for example ``GroupServiceStub(backends.channel("group-svc"))``."""
        if service not in self._channels:
            self._channels[service] = self._open(service)
        return self._channels[service]

    async def call(self, service: str, method: str, request: Message, response_class: type[Message]) -> Message:
        call = self.channel(service).unary_unary(
            method, request_serializer=type(request).SerializeToString, response_deserializer=response_class.FromString)
        return await call(request, timeout=DEFAULT_TIMEOUT_SECONDS, metadata=outgoing_metadata())

    def stream(self, service: str, method: str, request: Message, response_class: type[Message]) -> AsyncIterator[Message]:
        """Server stream for WebSocket modules. Cancelled when the consumer stops."""
        call = self.channel(service).unary_stream(
            method, request_serializer=type(request).SerializeToString, response_deserializer=response_class.FromString)
        return call(request, metadata=outgoing_metadata())

    async def health(self) -> dict[str, bool]:
        async def check(service: str) -> bool:
            stub = health_pb2_grpc.HealthStub(self.channel(service))
            try:
                reply = await stub.Check(health_pb2.HealthCheckRequest(), timeout=HEALTH_TIMEOUT_SECONDS)
            except grpc.RpcError:
                return False
            return reply.status == health_pb2.HealthCheckResponse.SERVING

        results = await asyncio.gather(*map(check, SERVICE_PORTS))
        return dict(zip(SERVICE_PORTS, results, strict=True))

    async def close(self) -> None:
        channels, self._channels = list(self._channels.values()), {}
        await asyncio.gather(*(channel.close() for channel in channels))
