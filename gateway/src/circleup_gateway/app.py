"""Assemble the gateway application."""
from __future__ import annotations

import importlib
import logging
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import grpc
from fastapi import FastAPI
from opentelemetry import trace
from opentelemetry.context import Context
from starlette.exceptions import HTTPException
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from circleup_grpc import SERVICE_PORTS

from .auth import Authenticator, IdentityAuthenticator
from .backends import Backends
from .config import GatewaySettings
from .errors import ApiError, error_response, unhandled
from .limits import RequestLimits
from .proxy import endpoint, rpc_failure
from .request_id import RequestIdMiddleware
from .routes import load_routes

log = logging.getLogger("circleup_gateway.access")
_HTTP_CODES = {404: ("NOT_FOUND", "No such route"), 405: ("UNIMPLEMENTED", "Method not allowed")}


async def _api_error(request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, ApiError)  # noqa: S101 - registered for this type only
    response = error_response(exc.status, exc.code, exc.reason, exc.message)
    if exc.retry_after is not None:
        response.headers["Retry-After"] = str(exc.retry_after)
    return response


async def _http_error(request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, HTTPException)  # noqa: S101 - registered for this type only
    code, message = _HTTP_CODES.get(exc.status_code, ("INVALID_ARGUMENT", "Request not accepted"))
    response = error_response(exc.status_code, code, "NOT_FOUND" if code == "NOT_FOUND" else "INVALID_ARGUMENT", message)
    if exc.headers and "Allow" in exc.headers:
        response.headers["Allow"] = exc.headers["Allow"]
    return response


class AccessLogMiddleware:
    """Log the route template, never the real path, query, headers or body."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        started, status = time.perf_counter(), 500

        async def observe(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
            await send(message)

        # A client's own trace headers are ignored; each request starts a new trace.
        tracer = trace.get_tracer("circleup_gateway")
        with tracer.start_as_current_span("request", context=Context(), kind=trace.SpanKind.SERVER,
                                          record_exception=False) as span:
            try:
                await self.app(scope, receive, observe)
            finally:
                self._finish(scope, status, started, span)

    @staticmethod
    def _finish(scope: Scope, status: int, started: float, span: trace.Span) -> None:
        route = getattr(scope.get("route"), "path", "unmatched")
        span.update_name(f"{scope['method']} {route}")
        span.set_attribute("http.response.status_code", status)
        if route not in ("/healthz", "/readyz"):
            log.info("request completed", extra={
                "http_method": scope["method"], "http_route": route, "http_status": status,
                "duration_ms": round((time.perf_counter() - started) * 1000, 2)})


def create_app(settings: GatewaySettings, backends: Backends, authenticator: Authenticator | None = None) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        yield
        await backends.close()

    app = FastAPI(title="CircleUp API", openapi_url=None, docs_url=None, redoc_url=None, lifespan=lifespan,
                  redirect_slashes=False)
    app.state.backends = backends
    app.state.authenticator = authenticator or IdentityAuthenticator(backends)
    app.state.limits = RequestLimits(settings.requests_per_minute)
    app.add_exception_handler(ApiError, _api_error)
    app.add_exception_handler(HTTPException, _http_error)
    app.add_exception_handler(grpc.aio.AioRpcError, rpc_failure)
    app.add_exception_handler(Exception, unhandled)

    @app.get("/healthz", include_in_schema=False)
    async def live() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/readyz", include_in_schema=False)
    async def ready() -> JSONResponse:
        services = await backends.health()
        is_ready = all(services[name] for name in settings.required_services)
        status = "ok" if all(services.values()) else "degraded" if is_ready else "unavailable"
        return JSONResponse({"status": status, "services": services}, 200 if is_ready else 503,
                            {"Cache-Control": "no-store"})

    for route in load_routes():
        app.add_api_route(route.path, endpoint(route, settings.max_body_bytes), methods=[route.http_method],
                          name=route.operation_id, response_model=None)
    for service in SERVICE_PORTS:
        module = importlib.import_module(f"circleup_gateway.routers.{service.removesuffix('-svc')}")
        app.include_router(module.router)
    # Added last, so it is outermost and covers every other layer's responses.
    app.add_middleware(AccessLogMiddleware)
    app.add_middleware(RequestIdMiddleware)
    return app
