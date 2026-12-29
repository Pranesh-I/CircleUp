"""The live location WebSocket (CU-071): ``/v1/groups/{group_id}/location/live/stream``.

Ordinary REST routes come from proto/circleup/location/v1/location.proto. Frames are JSON text: ``{"updated": {...}}``
with a LiveLocation, ``{"endedSessionId": "..."}``, and before the server closes ``{"error": {...}}`` in the API's
error format. The current positions come first, so a client that reconnects needs nothing else. What a client sends
is ignored.

Location decides who may watch and ends its stream within the five-second budget. The gateway adds a lease of its
own for the account of each open connection, renewed with Identity's CheckEligibilityBatch.
"""
from __future__ import annotations

import asyncio
import contextlib
import contextvars
import json
import logging
import time
from collections.abc import AsyncIterable

import grpc
from fastapi import APIRouter, WebSocket
from google.protobuf import json_format
from starlette.websockets import WebSocketDisconnect

from circleup.identity.v1 import identity_pb2
from circleup.location.v1 import location_pb2
from circleup_grpc.observability import request_id_var

from ..auth import authenticate
from ..backends import Backends
from ..errors import ApiError, error_response, from_rpc_error

#: The approved five-second budget (docs/requirements/business-rules-v1.md).
LEASE_SECONDS = 3.0
RENEW_SECONDS = 1.0
CHECK_TIMEOUT = 1.0
BATCH = 500
#: For the last frame and the close handshake with a client that may not answer. No position is sent by then.
CLOSE_TIMEOUT = 1.0
POLICY, TRY_LATER = 1008, 1013

log = logging.getLogger("circleup_gateway.location")
router = APIRouter()


class Connection:
    """An open WebSocket. Create it before authentication: its lease and sign-in count from then."""

    def __init__(self) -> None:
        self.account_id = ""
        self.since = time.time()
        self.lease_until = time.monotonic() + LEASE_SECONDS
        self.denied = asyncio.Event()

    async def ended(self) -> ApiError:
        """Wait until this connection may no longer be served, and say why."""
        while (left := self.lease_until - time.monotonic()) > 0:
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(self.denied.wait(), left)
                return ApiError(403, "PERMISSION_DENIED", "ACCOUNT_NOT_ACTIVE", "This account is not active")
        return ApiError(503, "UNAVAILABLE", "UNAVAILABLE", "Permission could not be confirmed")


class AccountLeases:
    """Rechecks the accounts of all open connections while there are any."""

    def __init__(self, backends: Backends) -> None:
        self._backends = backends
        self._open: set[Connection] = set()
        self._task: asyncio.Task[None] | None = None

    @contextlib.contextmanager
    def hold(self, connection: Connection):
        self._open.add(connection)
        if self._task is None or self._task.done():
            # An empty context: the check is the gateway's own and must not carry one user's principal.
            self._task = asyncio.create_task(self._renew(), context=contextvars.Context())
        try:
            yield
        finally:
            self._open.discard(connection)

    async def _renew(self) -> None:
        while self._open:
            started = time.monotonic()
            connections = list(self._open)
            accounts = sorted({c.account_id for c in connections})
            batches = [accounts[i:i + BATCH] for i in range(0, len(accounts), BATCH)]
            facts = {k: v for found in await asyncio.gather(*map(self._check, batches)) for k, v in found.items()}
            for connection in connections:
                found = facts.get(connection.account_id)
                if found is None:
                    continue  # not confirmed: the lease runs on, and out
                signed_out = found.HasField("sessions_valid_after") and (
                    found.sessions_valid_after.ToMicroseconds() / 1e6 > connection.since)
                if found.status != identity_pb2.ACCOUNT_STATUS_ACTIVE or signed_out:
                    connection.denied.set()
                else:
                    connection.lease_until = started + LEASE_SECONDS
            await asyncio.sleep(max(0.0, started + RENEW_SECONDS - time.monotonic()))

    async def _check(self, accounts: list[str]) -> dict[str, identity_pb2.CheckEligibilityResponse]:
        request = identity_pb2.CheckEligibilityBatchRequest(
            checks=[identity_pb2.CheckEligibilityRequest(account_id=a) for a in accounts])
        try:
            async with asyncio.timeout(CHECK_TIMEOUT):
                reply = await self._backends.call(
                    "identity-svc", "/circleup.identity.v1.IdentityService/CheckEligibilityBatch", request,
                    identity_pb2.CheckEligibilityBatchResponse)
        except (grpc.aio.AioRpcError, TimeoutError) as error:
            log.warning("lease check of %d accounts failed (%s)", len(accounts), type(error).__name__)
            return {}
        assert isinstance(reply, identity_pb2.CheckEligibilityBatchResponse)  # noqa: S101 - narrows the type
        if len(reply.results) != len(accounts):
            log.error("identity answered a different number of accounts")
            return {}
        return dict(zip(accounts, reply.results, strict=True))


def _leases(websocket: WebSocket) -> AccountLeases:
    state = websocket.app.state
    if not hasattr(state, "location_leases"):
        state.location_leases = AccountLeases(state.backends)
    return state.location_leases


class _Relay:
    """Reads the service's stream at full speed and keeps only the latest change of each session.

    A slow client therefore never has old positions waiting for it, and the end of the stream is seen at once.
    """

    def __init__(self, websocket: WebSocket, changes: AsyncIterable) -> None:
        self._websocket, self._changes = websocket, changes
        self._waiting: dict[str, location_pb2.WatchLiveLocationsResponse] = {}
        self._wake = asyncio.Event()

    async def read(self) -> ApiError:
        try:
            async for change in self._changes:
                self._waiting[change.updated.session_id or change.ended_session_id] = change
                self._wake.set()
        except grpc.aio.AioRpcError as error:
            return from_rpc_error(error)
        return ApiError(503, "UNAVAILABLE", "UNAVAILABLE", "The live stream ended")

    async def send(self) -> None:
        while True:
            await self._wake.wait()
            self._wake.clear()
            while self._waiting:
                change = self._waiting.pop(next(iter(self._waiting)))
                await self._websocket.send_text(json.dumps(json_format.MessageToDict(
                    change, always_print_fields_with_no_presence=True), separators=(",", ":")))

    async def receive(self) -> None:
        while (await self._websocket.receive())["type"] != "websocket.disconnect":
            pass


async def _serve(websocket: WebSocket, connection: Connection, changes: AsyncIterable) -> ApiError | None:
    """Relay until the first reason to stop. None if the client left."""
    relay = _Relay(websocket, changes)
    ends = [asyncio.ensure_future(connection.ended()), asyncio.ensure_future(relay.read())]
    client = [asyncio.ensure_future(relay.send()), asyncio.ensure_future(relay.receive())]
    try:
        await asyncio.wait([*ends, *client], return_when=asyncio.FIRST_COMPLETED)
        return next((task.result() for task in ends if task.done()), None)
    finally:
        for task in (*ends, *client):
            task.cancel()
        # Cancelling the reader cancels the stream in Location.
        await asyncio.gather(*ends, *client, return_exceptions=True)


@router.websocket("/v1/groups/{group_id}/location/live/stream")
async def live_locations(websocket: WebSocket, group_id: str) -> None:
    connection = Connection()
    try:
        connection.account_id = (await authenticate(websocket)).account_id
    except grpc.aio.AioRpcError as error:
        await _refuse(websocket, from_rpc_error(error))
        return
    except ApiError as error:
        await _refuse(websocket, error)
        return
    await websocket.accept()
    changes = websocket.app.state.backends.stream(
        "location-svc", "/circleup.location.v1.LocationService/WatchLiveLocations",
        location_pb2.WatchLiveLocationsRequest(group_id=group_id), location_pb2.WatchLiveLocationsResponse)
    with _leases(websocket).hold(connection):
        reason = await _serve(websocket, connection, changes)
    if reason is not None:
        body = {"error": {"code": reason.code, "reason": reason.reason, "message": reason.message,
                          "requestId": request_id_var.get() or ""}}
        with contextlib.suppress(TimeoutError, WebSocketDisconnect, RuntimeError, OSError):
            async with asyncio.timeout(CLOSE_TIMEOUT):
                await websocket.send_text(json.dumps(body))
                await websocket.close(TRY_LATER if reason.status >= 500 else POLICY)


async def _refuse(websocket: WebSocket, error: ApiError) -> None:
    """An ordinary HTTP error instead of the upgrade."""
    response = error_response(error.status, error.code, error.reason, error.message)
    if "websocket.http.response" in websocket.scope.get("extensions", {}):
        await websocket.send_denial_response(response)
    else:
        await websocket.close(POLICY)
