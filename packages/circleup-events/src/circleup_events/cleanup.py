"""Deletes events that were sent long ago (CU-052)."""
from __future__ import annotations

import asyncio
import datetime as dt
import logging

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from .messaging import Messaging

#: Small enough for the 10 seconds that a statement may take.
BATCH = 1000
CHECK_SECONDS = 3600.0

log = logging.getLogger("circleup_events.cleanup")


async def delete_sent_events(messaging: Messaging, sessions: async_sessionmaker[AsyncSession], keep: dt.timedelta) -> int:
    """Delete events sent longer than ``keep`` ago, in small transactions. Returns how many. Unsent events stay."""
    table, deleted = messaging.outbox, 0
    while True:
        async with sessions.begin() as session:
            old = select(table.c.event_id).where(table.c.publish_time < func.now() - keep).limit(BATCH)
            result = await session.execute(delete(table).where(
                table.c.event_id.in_(old.with_for_update(skip_locked=True))).returning(table.c.event_id))
            count = len(result.all())
        deleted += count
        if count < BATCH:
            return deleted


async def run(messaging: Messaging, sessions: async_sessionmaker[AsyncSession], keep: dt.timedelta) -> None:
    """Clean up every hour until cancelled."""
    while True:
        try:
            if deleted := await delete_sent_events(messaging, sessions, keep):
                log.info("deleted %d old sent events", deleted)
        except Exception as error:  # noqa: BLE001 - it is tried again in an hour
            log.warning("cleanup failed (%s); retrying later", type(error).__name__)
        await asyncio.sleep(CHECK_SECONDS)
