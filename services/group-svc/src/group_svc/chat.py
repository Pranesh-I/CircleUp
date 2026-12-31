"""The group's conversation, and who has the app open (CU-195, CU-197).

An open conversation asks for everything after the last change it knows. Numbers are given out under the group's
lock, so a later number is never visible before an earlier one, and nobody misses a message.
"""
from __future__ import annotations

import datetime as dt
import uuid
from collections.abc import Collection, Iterable, Sequence

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.group.v1 import group_pb2

from .models import ChatMessage, ChatReaction, Presence

#: Apps report every 60 seconds. One missed report does not make somebody look offline.
ONLINE_FOR = dt.timedelta(seconds=130)
#: As much of an answered message as is shown above the answer.
QUOTE_LENGTH = 200


async def messages(session: AsyncSession, rows: Sequence[ChatMessage],
                   blocked: Collection[str] = ()) -> list[group_pb2.ChatMessage]:
    """``rows`` with the messages they answer and their reactions, without the words of ``blocked`` people."""
    shown = [row for row in rows if row.text is not None and row.account_id not in blocked]
    answered = {row.reply_to for row in shown if row.reply_to}
    originals = {row.message_id: row for row in await session.scalars(
        select(ChatMessage).where(ChatMessage.message_id.in_(answered)))} if answered else {}
    reactions: dict[uuid.UUID, dict[str, list[str]]] = {}
    if shown:
        for given in await session.scalars(select(ChatReaction).where(
                ChatReaction.message_id.in_([row.message_id for row in shown]), ChatReaction.account_id.not_in(blocked))
                .order_by(ChatReaction.create_time, ChatReaction.account_id)):
            reactions.setdefault(given.message_id, {}).setdefault(given.kind, []).append(given.account_id)
    return [_message(row, blocked, originals, reactions.get(row.message_id, {})) for row in rows]


async def one(session: AsyncSession, row: ChatMessage, blocked: Collection[str] = ()) -> group_pb2.ChatMessage:
    return (await messages(session, [row], blocked))[0]


def _message(row: ChatMessage, blocked: Collection[str], originals: dict[uuid.UUID, ChatMessage],
             reactions: dict[str, list[str]]) -> group_pb2.ChatMessage:
    hidden = row.account_id in blocked
    result = group_pb2.ChatMessage(
        message_id=str(row.message_id), sequence=row.sequence, change=row.change, account_id=row.account_id,
        create_time=row.create_time, deleted=hidden or row.text is None, hidden=hidden)
    if result.deleted:
        return result
    result.text, result.photo_id = row.text or "", str(row.photo_id or "")
    if row.edit_time:
        result.edit_time.FromDatetime(row.edit_time)
    if row.reply_to:
        result.quote.message_id = str(row.reply_to)
        original = originals.get(row.reply_to)
        if original is not None and original.text is not None and original.account_id not in blocked:
            result.quote.account_id, result.quote.text = original.account_id, original.text[:QUOTE_LENGTH]
            result.quote.photo_id = str(original.photo_id or "")
    result.reactions.extend(group_pb2.ChatReaction(kind=group_pb2.ChatReactionKind.Value(f"CHAT_REACTION_KIND_{kind}"),
                                                   account_ids=people) for kind, people in reactions.items())
    return result


async def latest_change(session: AsyncSession, group_id: uuid.UUID) -> int:
    return await session.scalar(select(func.max(ChatMessage.change)).where(ChatMessage.group_id == group_id)) or 0


async def empty(session: AsyncSession, rows: Iterable[ChatMessage]) -> None:
    """Take everything out of messages that are deleted, also what others added to them."""
    for row in rows:
        row.text = row.photo_id = row.edit_time = row.reply_to = None
        await session.execute(delete(ChatReaction).where(ChatReaction.message_id == row.message_id))


async def erase(session: AsyncSession, group_id: uuid.UUID, account_id: str) -> None:
    """Delete all of somebody's messages and reactions in a group whose lock is held."""
    latest = await latest_change(session, group_id)
    in_group = select(ChatMessage).where(ChatMessage.group_id == group_id).order_by(ChatMessage.sequence)
    mine = list(await session.scalars(in_group.where(ChatMessage.account_id == account_id, ChatMessage.text.is_not(None))))
    await empty(session, mine)
    given = select(ChatReaction.message_id).where(ChatReaction.account_id == account_id)
    reacted = list(await session.scalars(in_group.where(ChatMessage.message_id.in_(given))))
    await session.execute(delete(ChatReaction).where(
        ChatReaction.account_id == account_id, ChatReaction.message_id.in_([row.message_id for row in reacted])))
    for change, row in enumerate([*mine, *reacted], latest + 1):
        row.change = change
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
