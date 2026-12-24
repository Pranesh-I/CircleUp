"""Call routes that cannot be generated, such as the LiveKit webhook.

Ordinary REST routes come from proto/circleup/call/v1/call.proto; do not add them
here. Call ``circleup_gateway.auth.authenticate`` first unless the route verifies
its own signature, then use ``app.state.backends``.
"""
from __future__ import annotations

from fastapi import APIRouter
from starlette.requests import Request
from starlette.responses import Response

from circleup.call.v1 import call_pb2

from ..errors import ApiError, invalid

router = APIRouter()
#: Call refuses more than this as well.
MAX_WEBHOOK_BYTES = 256 * 1024
#: A signature with LiveKit's claims has a few hundred characters.
MAX_AUTHORIZATION = 4096


@router.post("/v1/webhooks/livekit", include_in_schema=False)
async def livekit_webhook(request: Request) -> Response:
    """Pass a LiveKit webhook on unchanged. Call verifies its signature; nobody signs in here."""
    authorization = request.headers.get("authorization", "")
    if not authorization or len(authorization) > MAX_AUTHORIZATION:
        raise ApiError(401, "UNAUTHENTICATED", "UNAUTHENTICATED", "A signature is required")
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > MAX_WEBHOOK_BYTES:
            raise invalid("Request body is too large", 413)
    await request.app.state.backends.call(
        "call-svc", "/circleup.call.v1.CallService/HandleProviderEvent",
        call_pb2.HandleProviderEventRequest(body=bytes(body), authorization=authorization), call_pb2.HandleProviderEventResponse)
    return Response(status_code=204, headers={"Cache-Control": "no-store"})
