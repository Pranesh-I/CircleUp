"""Queries on Group's own database."""
from __future__ import annotations

import datetime as dt
import uuid
from collections.abc import Collection
from dataclasses import dataclass
from typing import cast

from sqlalchemy import ARRAY, ColumnElement, Select, Text, Uuid, and_, any_, column, func, literal, not_, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from circleup.group.v1 import group_pb2

from .models import Group, Invitation, Membership
from .policy import Relation, group_status, own_colour
from .rules import EffectiveRules, RuleSource

Position = tuple[dt.datetime, uuid.UUID]
#: Written exactly like the condition of the partial index, which PostgreSQL would not use for ``active``.
CURRENT = Membership.end_time.is_(None)


#: How many groups one search looks at before it returns what it has.
SEARCH_BATCH, SEARCH_BATCHES = 200, 5


@dataclass(frozen=True)
class State:
    """One group as committed, with the rules that apply to it."""

    group: Group
    owner_account_id: str
    member_count: int
    current: EffectiveRules

    @property
    def status(self) -> group_pb2.GroupStatus:
        group = self.group
        return group_status(member_count=self.member_count, minimum=self.current.rules.group_minimum_size,
                            activated=group.activate_time is not None, suspended=group.suspend_time is not None,
                            closed=group.close_time is not None)

    def role(self, membership: Membership) -> group_pb2.Member:
        relation = Relation.OWNER if membership.membership_id == self.group.owner_membership_id else Relation.MEMBER
        return group_pb2.Member(account_id=membership.account_id, join_time=membership.join_time, role=relation.role)

    def admin_message(self) -> group_pb2.Group:
        """For administrators: with the region."""
        message = self.message()
        message.region = self.group.region
        return message

    def message(self) -> group_pb2.Group:
        """For members. Leaves out the region, which could reveal where the creator is from."""
        group = self.group
        return group_pb2.Group(
            group_id=str(group.group_id), name=group.name, description=group.description, status=self.status,
            organization_id=group.organization_id or "", owner_account_id=self.owner_account_id,
            member_count=self.member_count, create_time=group.create_time, version=group.version,
            colour=cast(group_pb2.GroupColour, group.colour or own_colour(group.group_id)),
            picture_photo_id=str(group.picture_photo_id or ""), banner_photo_id=str(group.banner_photo_id or ""))


def parse_id(value: str) -> uuid.UUID | None:
    try:
        return uuid.UUID(value)
    except ValueError:
        return None


def storable(value: str) -> bool:
    """PostgreSQL text cannot hold NUL, so such a value matches nothing."""
    return "\x00" not in value


def _states() -> Select[Group, str, int]:
    owner = aliased(Membership)
    count = (select(func.count()).select_from(Membership).where(Membership.group_id == Group.group_id, CURRENT)
             .correlate(Group).scalar_subquery())
    return select(Group, owner.account_id, count).join(owner, owner.membership_id == Group.owner_membership_id)


class Store:
    def __init__(self, rules: RuleSource) -> None:
        self._rules = rules

    async def _with_rules(self, session: AsyncSession, query: Select[Group, str, int]) -> list[State]:
        rows = (await session.execute(query)).all()
        rules = await self._rules.effective_many(session, {(group.region, group.organization_id) for group, _, _ in rows})
        return [State(group, owner, count, rules[group.region, group.organization_id]) for group, owner, count in rows]

    async def states(self, session: AsyncSession, group_ids: Collection[uuid.UUID]) -> dict[uuid.UUID, State]:
        found = await self._with_rules(session, _states().where(Group.group_id == any_(literal(list(group_ids), ARRAY(Uuid)))))
        return {s.group.group_id: s for s in found}

    async def state(self, session: AsyncSession, group_id: uuid.UUID | None, *, lock: bool = False) -> State | None:
        """``lock`` makes changes to one group wait for each other until the transaction ends."""
        if group_id is None:
            return None
        if lock:
            # A statement of its own: the next one then sees what the previous holder committed.
            await session.execute(select(Group.group_id).where(Group.group_id == group_id).with_for_update())
        return (await self.states(session, [group_id])).get(group_id)

    async def groups_of(self, session: AsyncSession, account_id: str, after: Position | None,
                        limit: int) -> list[tuple[State, Position]]:
        """Open groups of a current member, last joined first. Includes suspended ones, so that they can be left."""
        mine = select(Membership.group_id, Membership.join_time, Membership.membership_id).join(
            Group, Group.group_id == Membership.group_id).where(
            Membership.account_id == account_id, CURRENT, Group.close_time.is_(None))
        if after:
            mine = mine.where(tuple_(Membership.join_time, Membership.membership_id) < after)
        rows = (await session.execute(
            mine.order_by(Membership.join_time.desc(), Membership.membership_id.desc()).limit(limit))).all()
        states = await self.states(session, [r.group_id for r in rows])
        return [(states[r.group_id], (r.join_time, r.membership_id)) for r in rows if r.group_id in states]

    async def search(self, session: AsyncSession, *, organization_ids: Collection[str] | None, region: str, name: str,
                     status: int, after: Position | None, limit: int) -> tuple[list[State], Position | None]:
        """One page of groups for administrators, newest first, and where the next one starts.

        Pending, active and restricted follow from the current rules, so those are told apart here and not in the
        query. A page can therefore be short, or empty, although there is a next one.
        """
        query = _states()
        if organization_ids is not None:
            query = query.where(Group.organization_id == any_(literal(sorted(organization_ids), ARRAY(Text))))
        if region:
            query = query.where(Group.region == region)
        if name:
            query = query.where(Group.name.icontains(name, autoescape=True))
        if status:
            closed, suspended = status == group_pb2.GROUP_STATUS_CLOSED, status == group_pb2.GROUP_STATUS_SUSPENDED
            query = query.where(Group.close_time.is_not(None) if closed else Group.close_time.is_(None))
            if not closed:
                query = query.where(Group.suspend_time.is_not(None) if suspended else Group.suspend_time.is_(None))
        query = query.order_by(Group.create_time.desc(), Group.group_id.desc()).limit(SEARCH_BATCH)
        page: list[State] = []
        for _ in range(SEARCH_BATCHES):
            batch = await self._with_rules(
                session, query.where(tuple_(Group.create_time, Group.group_id) < after) if after else query)
            for state in batch:
                if status and state.status != status:
                    continue
                if len(page) == limit:
                    return page, (page[-1].group.create_time, page[-1].group.group_id)
                page.append(state)
            if len(batch) < SEARCH_BATCH:
                return page, None
            after = batch[-1].group.create_time, batch[-1].group.group_id
        return page, after

    async def relations(self, session: AsyncSession,
                        pairs: Collection[tuple[State, str]]) -> dict[tuple[uuid.UUID, str], Relation]:
        """How each account stands to the group it is paired with. Missing pairs never were members."""
        asked = [(state, account_id) for state, account_id in pairs if storable(account_id)]
        owners = {state.group.group_id: state.owner_account_id for state, _ in asked}
        # Joined to exactly the pairs asked about: one index lookup each, however large the groups are.
        wanted = func.unnest(
            literal([state.group.group_id for state, _ in asked], ARRAY(Uuid)),
            literal([account_id for _, account_id in asked], ARRAY(Text)),
        ).table_valued(column("group_id", Uuid), column("account_id", Text), name="wanted").render_derived()
        rows = await session.execute(
            select(Membership.group_id, Membership.account_id, func.bool_or(CURRENT))
            .join(wanted, (Membership.group_id == wanted.c.group_id) & (Membership.account_id == wanted.c.account_id))
            .group_by(Membership.group_id, Membership.account_id))
        return {(group_id, account_id): Relation.FORMER if not active
                else Relation.OWNER if owners[group_id] == account_id else Relation.MEMBER
                for group_id, account_id, active in rows}

    async def relation(self, session: AsyncSession, state: State | None, account_id: str) -> Relation:
        if state is None:
            return Relation.NONE
        return (await self.relations(session, [(state, account_id)])).get((state.group.group_id, account_id), Relation.NONE)

    async def members(self, session: AsyncSession, group_id: uuid.UUID, after: Position | None = None,
                      limit: int | None = None) -> list[Membership]:
        """Current members, longest-standing first."""
        query = select(Membership).where(Membership.group_id == group_id, CURRENT)
        if after:
            query = query.where(tuple_(Membership.join_time, Membership.membership_id) > after)
        return list(await session.scalars(query.order_by(Membership.join_time, Membership.membership_id).limit(limit)))

    async def invitations_of(self, session: AsyncSession, group_id: uuid.UUID, status: str, after: Position | None,
                             limit: int) -> list[tuple[Invitation, bool]]:
        """A group's invitations, newest first, each with whether it expired unanswered. ``status`` may be empty."""
        expired = and_(Invitation.status == "PENDING", Invitation.expire_time <= func.clock_timestamp())
        query = select(Invitation, expired).where(Invitation.group_id == group_id)
        if status == "EXPIRED":
            query = query.where(expired)
        elif status:
            query = query.where(Invitation.status == status, not_(expired))
        if after:
            query = query.where(tuple_(Invitation.create_time, Invitation.invitation_id) < after)
        rows = await session.execute(
            query.order_by(Invitation.create_time.desc(), Invitation.invitation_id.desc()).limit(limit))
        return [(invitation, bool(late)) for invitation, late in rows]

    async def invitations_to(self, session: AsyncSession, addressed: ColumnElement[bool], after: Position | None,
                             limit: int) -> list[tuple[Invitation, str]]:
        """Invitations that can be accepted now, newest first, each with its group's name."""
        query = select(Invitation, Group.name).join(Group, Group.group_id == Invitation.group_id).where(
            addressed, Group.close_time.is_(None), Group.suspend_time.is_(None))
        if after:
            query = query.where(tuple_(Invitation.create_time, Invitation.invitation_id) < after)
        rows = await session.execute(
            query.order_by(Invitation.create_time.desc(), Invitation.invitation_id.desc()).limit(limit))
        return [(invitation, name) for invitation, name in rows]

    async def visible_profiles(self, session: AsyncSession, account_id: str, targets: Collection[str]) -> set[str]:
        """Targets that are or were in a group to which ``account_id`` belongs now."""
        mine = select(Membership.group_id).where(Membership.account_id == account_id, CURRENT)
        return set(await session.scalars(select(Membership.account_id).distinct().where(
            Membership.group_id.in_(mine), Membership.account_id.in_([i for i in targets if storable(i)]))))
