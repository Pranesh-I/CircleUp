"""What each member has not seen of a conversation, and who is told about a new message (CU-229)."""
from __future__ import annotations

import datetime as dt
import uuid

from sqlalchemy import exists, func, literal, not_, select, true
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from . import blocks
from .models import ChatMessage, ChatRead, Group, Membership, jobs
from .store import CURRENT

ANNOUNCE = "announce_message"
#: Whoever has the conversation open has seen the message by then, and is not told.
PATIENCE = dt.timedelta(seconds=5)
#: Counting stops here. The apps show 99+.
MAXIMUM_COUNT = 100


async def schedule(session: AsyncSession, message: ChatMessage) -> None:
    await jobs.schedule(session, ANNOUNCE, str(message.message_id), message.create_time + PATIENCE,
                        {"message_id": str(message.message_id)})


async def mark(session: AsyncSession, group_id: uuid.UUID, account_id: str, sequence: int) -> None:
    new = insert(ChatRead).values(group_id=group_id, account_id=account_id, read_sequence=sequence)
    await session.execute(new.on_conflict_do_update(
        index_elements=[ChatRead.group_id, ChatRead.account_id], where=ChatRead.read_sequence < new.excluded.read_sequence,
        set_={"read_sequence": new.excluded.read_sequence}))


async def counts(session: AsyncSession, account_id: str) -> dict[uuid.UUID, int]:
    """The person's open groups with unseen messages. Those from before they joined do not count."""
    unseen = select(literal(1).label("one")).select_from(ChatMessage).where(
        ChatMessage.group_id == Membership.group_id, ChatMessage.sequence > func.coalesce(ChatRead.read_sequence, 0),
        ChatMessage.create_time >= Membership.join_time, ChatMessage.account_id != account_id, ChatMessage.text.is_not(None),
        ChatMessage.account_id.not_in(blocks.blocked_by(account_id)),
    ).correlate(Membership, ChatRead).limit(MAXIMUM_COUNT).lateral()
    rows = await session.execute(
        select(Membership.group_id, func.count()).select_from(Membership)
        .join(Group, Group.group_id == Membership.group_id)
        .outerjoin(ChatRead, (ChatRead.group_id == Membership.group_id) & (ChatRead.account_id == Membership.account_id))
        .join(unseen, true())
        .where(Membership.account_id == account_id, CURRENT, Group.close_time.is_(None), Group.suspend_time.is_(None))
        .group_by(Membership.group_id))
    return {group_id: count for group_id, count in rows}


async def claim(session: AsyncSession, message: ChatMessage) -> list[str]:
    """Whom to tell about ``message``: who has not seen it, and was not told since they last looked.

    So a lively conversation is one notification, not a hundred. Whoever is returned counts as told, if ``session`` commits.
    """
    # Two messages of a group are decided one after the other. Not the group's own lock: people write meanwhile.
    await session.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(f"announce:{message.group_id}", 0))))
    read, told = func.coalesce(ChatRead.read_sequence, 0), func.coalesce(ChatRead.notified_sequence, 0)
    people = list(await session.scalars(
        select(Membership.account_id)
        .outerjoin(ChatRead, (ChatRead.group_id == Membership.group_id) & (ChatRead.account_id == Membership.account_id))
        .where(Membership.group_id == message.group_id, CURRENT, Membership.account_id != message.account_id,
               Membership.join_time <= message.create_time, read < message.sequence, told <= read,
               not_(exists().where(blocks.blocks(Membership.account_id, message.account_id))))
        .order_by(Membership.account_id)))
    if people:
        new = insert(ChatRead).values([{"group_id": message.group_id, "account_id": account_id,
                                        "notified_sequence": message.sequence} for account_id in people])
        await session.execute(new.on_conflict_do_update(
            index_elements=[ChatRead.group_id, ChatRead.account_id], set_={"notified_sequence": new.excluded.notified_sequence}))
    return people
