"""Outermost middleware: every request has an ID and every response returns it."""
from __future__ import annotations

import logging
import uuid

from starlette.datastructures import Headers, MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from circleup_grpc.interceptors import REQUEST_ID_KEY, valid_request_id
from circleup_grpc.observability import request_id_var

from .errors import internal_error

log = logging.getLogger("circleup_gateway")


class RequestIdMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] not in ("http", "websocket"):
            await self.app(scope, receive, send)
            return
        supplied = Headers(scope=scope).get(REQUEST_ID_KEY)
        request_id = supplied if valid_request_id(supplied) else uuid.uuid4().hex
        token = request_id_var.set(request_id)
        started = complete = False

        async def send_with_id(message: Message) -> None:
            nonlocal started, complete
            if message["type"] in ("http.response.start", "websocket.accept"):
                started = True
                MutableHeaders(scope=message)[REQUEST_ID_KEY] = request_id
            await send(message)
            complete = message["type"] == "http.response.body" and not message.get("more_body")

        try:
            await self.app(scope, receive, send_with_id)
        except Exception:
            log.exception("unhandled gateway error")
            if complete:
                return  # the framework answered with ``unhandled`` and re-raised
            if started or scope["type"] != "http":
                raise
            await internal_error()(scope, receive, send_with_id)
        finally:
            request_id_var.reset(token)
