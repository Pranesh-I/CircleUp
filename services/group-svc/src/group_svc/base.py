"""What every part of the GroupService handlers shares."""
from __future__ import annotations

import uuid
from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from circleup.group.v1 import group_pb2_grpc
from circleup_grpc import Unavailable, current_actor

from . import policy
from .app import Dependencies
from .identity import is_active
from .policy import Relation
from .store import State, Store, parse_id


@dataclass(frozen=True)
class Decision:
    #: An ErrorReason name without its prefix. Empty when allowed.
    reason: str
    relation: Relation = Relation.NONE
    state: State | None = None


class Methods(group_pb2_grpc.GroupServiceServicer):
    def __init__(self, dependencies: Dependencies | None = None) -> None:
        self._dependencies = dependencies
        self._store = Store(dependencies.rules) if dependencies else None

    @property
    def _deps(self) -> Dependencies:
        if self._dependencies is None:
            raise Unavailable("The service is starting")
        return self._dependencies

    @property
    def _groups(self) -> Store:
        if self._store is None:
            raise Unavailable("The service is starting")
        return self._store

    # --- decisions ---

    async def _decide(self, account_id: str, group_id: str, action: int) -> Decision:
        async with self._deps.sessions() as session:
            state = await self._groups.state(session, parse_id(group_id))
            relation = await self._groups.relation(session, state, account_id)
        if state is None or relation is Relation.NONE:
            return Decision("NOT_A_MEMBER")  # does not reveal whether the group exists
        reason = policy.denial(action, relation, state.status, state.member_count, state.current.rules)
        if not reason:
            eligibility = await self._deps.identity.check(account_id, state.current.join_ages)
            reason = policy.account_denial(action, active=is_active(eligibility), age_eligible=eligibility.age_eligible)
        return Decision(reason, relation, state)

    async def _require(self, group_id: str, action: int) -> tuple[str, State]:
        """The acting account and the group, or the error that says why the action is refused."""
        account_id = current_actor().account_id
        decision = await self._decide(account_id, group_id, action)
        if decision.reason or decision.state is None:
            raise policy.denied(decision.reason)
        return account_id, decision.state

    async def _lock(self, session: AsyncSession, group_id: uuid.UUID, account_id: str, action: int) -> State:
        """Lock the group and decide again, now that nothing can change until the commit."""
        state = await self._groups.state(session, group_id, lock=True)
        relation = await self._groups.relation(session, state, account_id)
        if state is None:
            raise policy.denied("NOT_A_MEMBER")
        reason = policy.denial(action, relation, state.status, state.member_count, state.current.rules)
        if reason:
            raise policy.denied(reason)
        return state
