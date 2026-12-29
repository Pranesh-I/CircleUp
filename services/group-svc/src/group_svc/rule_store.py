"""Committed rules: the revisions of each scope, and all scopes composed (CU-025, CU-026, CU-058).

Composition follows OPEN-03: the highest minimum, the lowest maximum, and a feature
is on only if no applicable scope turns it off. Nothing here is cached, because a
published revision applies to the very next decision.
"""
from __future__ import annotations

import uuid
from collections.abc import Collection, Iterable, Mapping, Sequence
from typing import Any, NamedTuple

from sqlalchemy import ARRAY, Text, and_, any_, literal, or_, select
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


async def lock(session: AsyncSession) -> None:
    """Let one revision at a time be published, in any scope. Two that fit alone may contradict each other.

    Decisions do not wait: they read the last committed rules.
    """
    await session.execute(select(ActiveRules.scope).where(ActiveRules.scope == "GLOBAL").with_for_update())


async def add(session: AsyncSession, scope: str, scope_id: str, values: Mapping[str, Any], *, reason: str,
              author_account_id: uuid.UUID, region: str | None = None) -> RuleRevision:
    """Store a new immutable revision and make it the current one of its scope."""
    revision = RuleRevision(revision_id=uuid.uuid4(), scope=scope, scope_id=scope_id, reason=reason,
                            author_account_id=author_account_id, **values)
    session.add(revision)
    await session.flush()
    await session.merge(ActiveRules(scope=scope, scope_id=scope_id, revision_id=revision.revision_id, region=region))
    await session.flush()
    await session.refresh(revision)
    return revision


async def history(session: AsyncSession, scope: str, scope_id: str, before: uuid.UUID | None, limit: int) -> list[RuleRevision]:
    """The revisions of one scope, newest first, older than revision ``before``."""
    query = select(RuleRevision).where(RuleRevision.scope == scope, RuleRevision.scope_id == scope_id)
    if before:
        query = query.where(RuleRevision.revision < select(RuleRevision.revision).where(
            RuleRevision.revision_id == before).scalar_subquery())
    return list(await session.scalars(query.order_by(RuleRevision.revision.desc()).limit(limit)))


async def published(session: AsyncSession) -> list[tuple[RuleRevision, str | None]]:
    """The current revision of every scope, with the region of an organization."""
    rows = await session.execute(select(RuleRevision, ActiveRules.region).join(
        ActiveRules, ActiveRules.revision_id == RuleRevision.revision_id))
    return [(revision, region) for revision, region in rows]


async def _active(session: AsyncSession, scopes: Collection[Scope]) -> list[RuleRevision]:
    ids: dict[str, list[str]] = {}
    for scope, scope_id in scopes:
        ids.setdefault(scope, []).append(scope_id)
    # One array per scope. The driver would parse hundreds of single parameters on every call.
    query = (select(RuleRevision).join(ActiveRules, ActiveRules.revision_id == RuleRevision.revision_id)
             .where(or_(*(and_(ActiveRules.scope == scope, ActiveRules.scope_id == any_(literal(found, ARRAY(Text))))
                          for scope, found in ids.items()))))
    return list(await session.scalars(query))


def _scopes(region: str, organization_ids: Iterable[str]) -> list[Scope]:
    return [_GLOBAL, ("REGION", region), *(("ORGANIZATION", o) for o in sorted(set(organization_ids)))]


async def compose(session: AsyncSession, region: str, organization_ids: Iterable[str] = ()) -> ComposedRules:
    """The rules for a region and organizations."""
    key = (region, tuple(organization_ids))
    return (await compose_many(session, [key]))[key]


async def compose_scope(session: AsyncSession, scope: Scope, region: str | None = None) -> group_pb2.RuleSet:
    """What applies in one scope: its own rules with those of the wider scopes. ``region`` is an organization's."""
    kind, scope_id = scope
    if kind == "ORGANIZATION" and region is None:
        region = await session.scalar(select(ActiveRules.region).where(
            ActiveRules.scope == kind, ActiveRules.scope_id == scope_id))
    if kind == "REGION":
        region = scope_id
    # No region has an empty code, so nothing is found for it.
    return (await compose(session, region or "", [scope_id] if kind == "ORGANIZATION" else [])).rules


async def compose_many(session: AsyncSession, wanted: Collection[Applicable]) -> dict[Applicable, ComposedRules]:
    """The rules for each region with its organizations.

    One statement, so all scopes are read at the same moment and many groups cost no more queries than one.
    """
    scopes = {key: _scopes(*key) for key in wanted}
    if not scopes:
        return {}
    active = {(r.scope, r.scope_id): r for r in await _active(session, {s for group in scopes.values() for s in group})}
    if _GLOBAL not in active:
        raise RuntimeError("no global rules are active")  # never decide without the base rules
    # Most organizations have no rules of their own, so many groups share the same revisions.
    composed: dict[tuple[int, ...], ComposedRules] = {}
    result = {}
    for key, group in scopes.items():
        found = [active[s] for s in group if s in active]
        revisions = tuple(r.revision for r in found)
        if revisions not in composed:
            composed[revisions] = ComposedRules(combine([values_of(r) for r in found]), max(revisions))
        result[key] = composed[revisions]
    return result


def values_of(revision: RuleRevision) -> dict[str, Any]:
    """The rules that a revision sets, by field name."""
    return {name: value for name in _FIELDS if (value := getattr(revision, name)) not in (None, [])}


def _message(values: Mapping[str, Any]) -> group_pb2.RuleSet:
    images: list[Any] = [f"IMAGE_TYPE_{name}" for name in values.get(_IMAGE_TYPES, ())]
    return group_pb2.RuleSet(accepted_image_types=images, **{k: v for k, v in values.items() if k != _IMAGE_TYPES})


def to_message(revision: RuleRevision) -> group_pb2.RuleSet:
    return _message(values_of(revision))


def from_message(rules: group_pb2.RuleSet) -> dict[str, Any]:
    """The rules that a message sets, by field name, as ``add`` takes them."""
    values = {name: getattr(rules, name) for name in _FIELDS if name != _IMAGE_TYPES and rules.HasField(name)}
    if rules.accepted_image_types:
        values[_IMAGE_TYPES] = sorted(
            {group_pb2.ImageType.Name(t).removeprefix("IMAGE_TYPE_") for t in rules.accepted_image_types})
    return values


def combine(sets: Sequence[Mapping[str, Any]]) -> group_pb2.RuleSet:
    """Strictest of the given rules, each a mapping from field name to value."""
    result: dict[str, Any] = {}
    for name in _FIELDS:
        given = [s[name] for s in sets if name in s]
        if not given:
            continue
        if name == _IMAGE_TYPES:
            result[name] = sorted(set(given[0]).intersection(*given[1:]))
        elif name.endswith("_enabled"):
            result[name] = all(given)
        else:
            result[name] = max(given) if "_minimum_" in name else min(given)
    if _IMAGE_TYPES in result and not result[_IMAGE_TYPES]:
        result["images_enabled"] = False  # an empty list would read as "no restriction"
    return _message(result)


def age_rules(rules: group_pb2.RuleSet) -> group_pb2.RuleSet:
    return group_pb2.RuleSet(**{name: getattr(rules, name) for name in _AGE_RULES if rules.HasField(name)})
