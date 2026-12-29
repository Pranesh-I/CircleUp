"""Keeps a broker connection alive for a worker."""
from __future__ import annotations

import asyncio
import logging
from collections.abc import Awaitable, Callable

from aio_pika.abc import AbstractConnection

from .config import BrokerSettings

MAX_RECONNECT_SECONDS = 5.0


async def keep_connected(settings: BrokerSettings, work: Callable[[AbstractConnection, asyncio.Event], Awaitable[None]],
                         log: logging.Logger) -> None:
    """Run ``work`` on a connection, and again on a new one whenever it ends or fails, until cancelled."""
    delay = 0.5
    while True:
        try:
            connection = await settings.connect()
            try:
                closed = asyncio.Event()
                connection.close_callbacks.add(lambda *_, closed=closed: closed.set())
                delay = 0.5
                await work(connection, closed)
            finally:
                await connection.close()
        except Exception as error:  # noqa: BLE001 - a background worker must survive every failure
            # The type only: driver messages can contain statement parameters.
            log.warning("event worker interrupted; retrying", extra={"error_type": type(error).__name__})
        await asyncio.sleep(delay)
        delay = min(delay * 2, MAX_RECONNECT_SECONDS)
