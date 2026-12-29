"""Whom somebody does not want to hear from (CU-228). The blocked person is never told.

A block hides invitations and chat messages from the person who set it. In a group that both belong to, everything else
stays: shared expenses, events and calls concern the whole group.
"""
from __future__ import annotations

from sqlalchemy import ColumnElement, Select, and_, delete, exists, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import InstrumentedAttribute, aliased

from .models import Block, Membership


def blocked_by(account_id: str) -> Select[str]:
    return select(Block.blocked_account_id).where(Block.account_id == account_id)


def blocks(who: InstrumentedAttribute[str], whom: str) -> ColumnElement[bool]:
    return and_(Block.account_id == who, Block.blocked_account_id == whom)


async def forget(session: AsyncSession, account_id: str) -> None:
    """After an account was deleted: its own blocks, and those against it."""
    await session.execute(delete(Block).where(or_(Block.account_id == account_id, Block.blocked_account_id == account_id)))


async def have_met(session: AsyncSession, one: str, other: str) -> bool:
    """Whether they share or shared a group. Otherwise anybody could find out which accounts exist."""
    theirs = aliased(Membership)
    return bool(await session.scalar(select(exists().where(
        Membership.account_id == one, theirs.group_id == Membership.group_id, theirs.account_id == other))))
