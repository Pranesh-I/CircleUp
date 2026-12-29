"""The notification WebSocket: ``/v1/me/notifications/stream``.

Ordinary REST routes come from proto/circleup/notification/v1/notification.proto. Frames are JSON text:
``{"notification": {...}}`` as in the list, and before the server closes ``{"error": {...}}`` in the API's error
format. Only new notifications arrive here, so a client reads the list after it has connected, also when it connects
again. It can then see one twice, with the same ``notificationId``. What a client sends is ignored.

As for the live location, the account of each open connection holds a lease that is renewed with Identity.
"""
from __future__ import annotations

import asyncio
import contextlib
import json
from collections.abc import AsyncIterable

import grpc
from fastapi import APIRouter, WebSocket
from google.protobuf import json_format
from starlette.websockets import WebSocketDisconnect

from circleup.notification.v1 import notification_pb2
from circleup_grpc.observability import request_id_var

from ..auth import authenticate
from ..errors import ApiError, from_rpc_error
from .location import CLOSE_TIMEOUT, POLICY, TRY_LATER, Connection, _leases, _refuse

router = APIRouter()


async def _relay(websocket: WebSocket, found: AsyncIterable) -> ApiError | None:
    """Why the stream ended, or None if the client left. A client that does not read holds up only its own stream."""
    try:
        async for reply in found:
            await websocket.send_text(json.dumps(json_format.MessageToDict(
                reply, always_print_fields_with_no_presence=True), separators=(",", ":")))
    except grpc.aio.AioRpcError as error:
        return from_rpc_error(error)
    except (WebSocketDisconnect, RuntimeError, OSError):
        return None
    return ApiError(503, "UNAVAILABLE", "UNAVAILABLE", "The notification stream ended")


async def _until_disconnect(websocket: WebSocket) -> None:
    while (await websocket.receive())["type"] != "websocket.disconnect":
        pass


async def _serve(websocket: WebSocket, connection: Connection, found: AsyncIterable) -> ApiError | None:
    """Relay until the first reason to stop. None if the client left."""
    ends = [asyncio.ensure_future(connection.ended()), asyncio.ensure_future(_relay(websocket, found))]
    client = asyncio.ensure_future(_until_disconnect(websocket))
    try:
        await asyncio.wait([*ends, client], return_when=asyncio.FIRST_COMPLETED)
        return None if client.done() else next(task.result() for task in ends if task.done())
    finally:
        for task in (*ends, client):
            task.cancel()
        # Cancelling the relay cancels the stream in Notification.
        await asyncio.gather(*ends, client, return_exceptions=True)


@router.websocket("/v1/me/notifications/stream")
async def notifications(websocket: WebSocket) -> None:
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
    found = websocket.app.state.backends.stream(
        "notification-svc", "/circleup.notification.v1.NotificationService/WatchNotifications",
        notification_pb2.WatchNotificationsRequest(), notification_pb2.WatchNotificationsResponse)
    with _leases(websocket).hold(connection):
        reason = await _serve(websocket, connection, found)
    if reason is not None:
        body = {"error": {"code": reason.code, "reason": reason.reason, "message": reason.message,
                          "requestId": request_id_var.get() or ""}}
        with contextlib.suppress(TimeoutError, WebSocketDisconnect, RuntimeError, OSError):
            async with asyncio.timeout(CLOSE_TIMEOUT):
                await websocket.send_text(json.dumps(body))
                await websocket.close(TRY_LATER if reason.status >= 500 else POLICY)
