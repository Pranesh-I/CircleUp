"""Effective rules for a group. The only place that decides where rules come from."""
from __future__ import annotations

from collections.abc import Collection
from dataclasses import dataclass
from typing import Protocol

from sqlalchemy.ext.asyncio import AsyncSession

from circleup.group.v1 import group_pb2

from . import rule_store

#: What decides which rules apply to a group: its region and its organization, if any.
Place = tuple[str, str | None]


@dataclass(frozen=True)
class EffectiveRules:
    rules: group_pb2.RuleSet
    #: Highest revision among the scopes that apply.
    revision: int

    @property
    def join_ages(self) -> tuple[int | None, int | None]:
        """Lowest and highest age for being in a group. None means unbounded."""
        rules = self.rules
        return (rules.join_minimum_age if rules.HasField("join_minimum_age") else None,
                rules.join_maximum_age if rules.HasField("join_maximum_age") else None)


class RuleSource(Protocol):
    async def effective(self, session: AsyncSession, region: str, organization_id: str | None) -> EffectiveRules:
        """Compose the committed rules of all scopes that apply. Reads through ``session``, never a cache."""
        ...

    async def effective_many(self, session: AsyncSession, places: Collection[Place]) -> dict[Place, EffectiveRules]:
        """The same for many groups, with a fixed number of queries."""
        ...


class StoredRules:
    """The published revisions in Group's own database (CU-025)."""

    async def effective(self, session: AsyncSession, region: str, organization_id: str | None) -> EffectiveRules:
        place = (region, organization_id)
        return (await self.effective_many(session, [place]))[place]

    async def effective_many(self, session: AsyncSession, places: Collection[Place]) -> dict[Place, EffectiveRules]:
        keys: dict[Place, rule_store.Applicable] = {p: (p[0], (p[1],) if p[1] else ()) for p in places}
        found = await rule_store.compose_many(session, set(keys.values()))
        return {place: EffectiveRules(found[key].rules, found[key].revision) for place, key in keys.items()}
