"""What every end of a membership and of a group does, whoever causes it.

Each function needs a ``State`` that was read under the group's lock, in the same transaction.
"""
from __future__ import annotations

from sqlalchemy import func, update
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.group.v1 import group_pb2

from . import outbound
from .invitations import WITHDRAWN
from .models import Invitation, Membership
from .store import CURRENT, State, Store


async def changed(store: Store, session: AsyncSession, state: State, was: int | None = None) -> None:
    """Raise the version after a change of members or status, and act on what it did to the group's status.

    ``state`` is from before a change of members. ``was`` is the earlier status, needed when the group itself was
    changed. Notes the first time the group is large enough, and ends sharing and calls when it no longer is.
    """
    group, active = state.group, (state.status if was is None else was) == group_pb2.GROUP_STATUS_ACTIVE
    group.version += 1
    await session.flush()
    now = await store.state(session, group.group_id)
    if now is not None and now.status == group_pb2.GROUP_STATUS_ACTIVE:
        if group.activate_time is None:
            group.activate_time = func.now()
            await session.flush()
    elif active:
        await outbound.revoke(session, f"{group.group_id}:{group.version}", "GROUP_NOT_ACTIVE", group_id=group.group_id)
    await session.refresh(group)


async def end(store: Store, session: AsyncSession, state: State, member: Membership, reason: str) -> None:
    """End a membership, keep it on record, and store the requests that end its sharing and calls."""
    member.end_time = func.clock_timestamp()
    await outbound.revoke(session, str(member.membership_id), reason, group_id=member.group_id, account_id=member.account_id)
    await changed(store, session, state)


async def close(store: Store, session: AsyncSession, state: State) -> None:
    """Close a group for good. Its members become former members, who can still settle their debts."""
    group_id, was = state.group.group_id, state.status
    state.group.close_time = func.clock_timestamp()
    await session.execute(update(Membership).where(Membership.group_id == group_id, CURRENT).values(
        end_time=func.clock_timestamp()))
    await session.execute(update(Invitation).where(
        Invitation.group_id == group_id, Invitation.status == "PENDING").values(**WITHDRAWN))
    await changed(store, session, state, was)
