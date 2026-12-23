"""Committed rules: the current revision of each scope, and all scopes composed (CU-025, CU-026).

Composition follows OPEN-03: the highest minimum, the lowest maximum, and a feature
is on only if no applicable scope turns it off. Nothing here is cached, because a
published revision applies to the very next decision.
"""
from __future__ import annotations

from collections.abc import Collection, Iterable, Sequence
from typing import Any, NamedTuple

from sqlalchemy import select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.group.v1 import group_pb2

from .models import ActiveRules, RuleRevision

_FIELDS = [f.name for f in group_pb2.RuleSet.DESCRIPTOR.fields]
_IMAGE_TYPES = "accepted_image_types"
#: A scope and its ID: a region code or an organization ID, empty for GLOBAL.
Scope = tuple[str, str]
_GLOBAL: Scope = ("GLOBAL", "")
#: A region and the organizations whose rules apply together.
Applicable = tuple[str, tuple[str, ...]]
_AGE_RULES = ("registration_minimum_age", "registration_maximum_age", "join_minimum_age", "join_maximum_age")


class ComposedRules(NamedTuple):
    rules: group_pb2.RuleSet
    #: The highest revision among the scopes that apply. All scopes share one sequence.
    revision: int


async def current(session: AsyncSession, scope: str, scope_id: str = "") -> RuleRevision | None:
    """The revision that applies now in one scope, or None if the scope has no rules of its own."""
    found = await _active(session, [(scope, scope_id)])
    return found[0] if found else None


async def _active(session: AsyncSession, scopes: Collection[Scope]) -> list[RuleRevision]:
    query = (select(RuleRevision).join(ActiveRules, ActiveRules.revision_id == RuleRevision.revision_id)
             .where(tuple_(ActiveRules.scope, ActiveRules.scope_id).in_(scopes)))
    return list(await session.scalars(query))


def _scopes(region: str, organization_ids: Iterable[str]) -> list[Scope]:
    return [_GLOBAL, ("REGION", region), *(("ORGANIZATION", o) for o in sorted(set(organization_ids)))]


async def compose(session: AsyncSession, region: str, organization_ids: Iterable[str] = ()) -> ComposedRules:
    """The rules for a region and organizations."""
    key = (region, tuple(organization_ids))
    return (await compose_many(session, [key]))[key]


async def compose_many(session: AsyncSession, wanted: Collection[Applicable]) -> dict[Applicable, ComposedRules]:
    """The rules for each region with its organizations.

    One statement, so all scopes are read at the same moment and many groups cost no more queries than one.
    """
    scopes = {key: _scopes(*key) for key in wanted}
    if not scopes:
        return {}
    active = {(r.scope, r.scope_id): (to_message(r), r.revision)
              for r in await _active(session, sorted({s for group in scopes.values() for s in group}))}
    if _GLOBAL not in active:
        raise RuntimeError("no global rules are active")  # never decide without the base rules
    result = {}
    for key, group in scopes.items():
        found = [active[s] for s in group if s in active]
        result[key] = ComposedRules(combine([rules for rules, _ in found]), max(revision for _, revision in found))
    return result


def to_message(revision: RuleRevision) -> group_pb2.RuleSet:
    values: dict[str, Any] = {name: getattr(revision, name) for name in _FIELDS if name != _IMAGE_TYPES}
    images: list[Any] = [f"IMAGE_TYPE_{name}" for name in revision.accepted_image_types]
    return group_pb2.RuleSet(accepted_image_types=images, **{k: v for k, v in values.items() if v is not None})


def combine(sets: Sequence[group_pb2.RuleSet]) -> group_pb2.RuleSet:
    result: dict[str, Any] = {}
    for name in _FIELDS:
        if name == _IMAGE_TYPES:
            continue
        given = [getattr(s, name) for s in sets if s.HasField(name)]
        if given:
            result[name] = all(given) if name.endswith("_enabled") else max(given) if "_minimum_" in name else min(given)
    images = [set(s.accepted_image_types) for s in sets if s.accepted_image_types]
    common = sorted(set.intersection(*images)) if images else []
    if images and not common:
        result["images_enabled"] = False  # an empty list would read as "no restriction"
    return group_pb2.RuleSet(accepted_image_types=common, **result)


def age_rules(rules: group_pb2.RuleSet) -> group_pb2.RuleSet:
    return group_pb2.RuleSet(**{name: getattr(rules, name) for name in _AGE_RULES if rules.HasField(name)})
