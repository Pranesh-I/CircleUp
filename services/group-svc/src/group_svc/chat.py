"""The group's conversation, and who has the app open (CU-195, CU-197).

An open conversation asks for everything after the last change it knows. Numbers are given out under the group's
lock, so a later number is never visible before an earlier one, and nobody misses a message.
"""
from __future__ import annotations

import datetime as dt
import uuid
from collections.abc import Collection

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.group.v1 import group_pb2

from .models import ChatMessage, Presence

#: Apps report every 60 seconds. One missed report does not make somebody look offline.
ONLINE_FOR = dt.timedelta(seconds=130)


def message(row: ChatMessage, blocked: Collection[str] = ()) -> group_pb2.ChatMessage:
    """``blocked``: the people whose words the reader does not want to see."""
    hidden = row.account_id in blocked
    return group_pb2.ChatMessage(
        message_id=str(row.message_id), sequence=row.sequence, change=row.change, account_id=row.account_id,
        text="" if hidden else row.text or "", create_time=row.create_time, deleted=hidden or row.text is None, hidden=hidden)


async def latest_change(session: AsyncSession, group_id: uuid.UUID) -> int:
    return await session.scalar(select(func.max(ChatMessage.change)).where(ChatMessage.group_id == group_id)) or 0


async def erase(session: AsyncSession, group_id: uuid.UUID, account_id: str) -> None:
    """Delete all of somebody's messages in a group whose lock is held."""
    latest = await latest_change(session, group_id)
    rows = await session.scalars(select(ChatMessage).where(
        ChatMessage.group_id == group_id, ChatMessage.account_id == account_id, ChatMessage.text.is_not(None))
        .order_by(ChatMessage.sequence))
    for change, row in enumerate(rows, latest + 1):
        row.text, row.change = None, change
    await session.flush()


async def last_seen(session: AsyncSession, account_ids: Collection[str]) -> dict[str, tuple[dt.datetime, bool]]:
    """When each account was last seen, and whether that is now."""
    rows = await session.execute(select(
        Presence.account_id, Presence.last_seen_time, Presence.last_seen_time > func.now() - ONLINE_FOR,
    ).where(Presence.account_id.in_(account_ids)))
    return {account_id: (time, online) for account_id, time, online in rows}


def with_presence(member: group_pb2.Member, seen: tuple[dt.datetime, bool] | None) -> group_pb2.Member:
    if seen:
        member.last_seen_time.FromDatetime(seen[0])
        member.online = seen[1]
    return member
