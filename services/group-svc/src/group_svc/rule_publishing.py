"""Publishing a rule revision: checked against every scope it combines with, audited and announced (CU-060)."""
from __future__ import annotations

import uuid
from collections.abc import Iterator, Mapping
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from circleup.common.v1 import audit_pb2, events_pb2
from circleup.group.v1 import group_pb2
from circleup_grpc import Conflict, FailedPrecondition, InvalidArgument

from . import audit, rule_store
from .models import RuleRevision, messaging

#: The lowest value of each rule, whoever sets it. The database checks the same.
LOWEST = {"registration_minimum_age": 18, "registration_maximum_age": 18, "join_minimum_age": 18, "join_maximum_age": 18,
          "group_minimum_size": 2, "group_maximum_size": 2, "maximum_image_bytes": 1, "group_storage_bytes": 1,
          "maximum_call_participants": 2, "maximum_call_duration_seconds": 1}
RANGES = (("registration_minimum_age", "registration_maximum_age"), ("join_minimum_age", "join_maximum_age"),
          ("group_minimum_size", "group_maximum_size"))
MINIMUM_AGES = ("registration_minimum_age", "join_minimum_age")
#: The global rules are the base of all others. Only a maximum age may be left out: it means unbounded.
OPTIONAL = ("registration_maximum_age", "join_maximum_age")

Values = Mapping[str, Any]


def _contradiction(message: str) -> FailedPrecondition:
    return FailedPrecondition(message, reason="CONTRADICTORY_RULES")


def checked(scope: str, rules: group_pb2.RuleSet) -> dict[str, Any]:
    """The rules to store, or what is wrong with them on their own."""
    known = {number for name, number in group_pb2.ImageType.items() if number}
    if any(t not in known for t in rules.accepted_image_types):
        raise InvalidArgument("accepted_image_types contains an unknown type")
    values = rule_store.from_message(rules)
    for name, lowest in LOWEST.items():
        if name in values and values[name] < lowest:
            raise InvalidArgument(f"{name} must be at least {lowest}")
    if scope == "GLOBAL":
        missing = [f.name for f in rules.DESCRIPTOR.fields if f.name not in values and f.name not in OPTIONAL]
        if missing:
            raise InvalidArgument(f"The global rules must set {', '.join(missing)}")
    return values


def combinations(published: Mapping[rule_store.Scope, tuple[Values, str | None]],
                 changed: rule_store.Scope) -> Iterator[list[Values]]:
    """Every set of scopes that can apply together and includes ``changed``, widest first."""
    base = published["GLOBAL", ""][0]
    regions: dict[str | None, Values] = {key: values for (scope, key), (values, _) in published.items() if scope == "REGION"}
    if changed[0] == "GLOBAL":
        yield [base]
    for key, values in regions.items():
        if changed in (("GLOBAL", ""), ("REGION", key)):
            yield [base, values]
    for (scope, key), (values, region) in published.items():
        if scope == "ORGANIZATION" and changed in (("GLOBAL", ""), ("REGION", region), (scope, key)):
            yield [base, *([regions[region]] if region in regions else []), values]


def require_consistent(sets: list[Values]) -> None:
    composed = rule_store.combine(sets)
    for low, high in RANGES:
        if composed.HasField(low) and composed.HasField(high) and getattr(composed, low) > getattr(composed, high):
            raise _contradiction(f"Together with the other rules that apply, {low} would be above {high}")


async def publish(session: AsyncSession, scope: str, scope_id: str, rules: group_pb2.RuleSet, *, expected_revision: int,
                  reason: str, author: str, region: str | None = None) -> RuleRevision:
    """Store the revision, its audit entry and the RulesChanged event in one transaction, or nothing."""
    values, changed = checked(scope, rules), (scope, scope_id)
    await rule_store.lock(session)
    active = await rule_store.current(session, scope, scope_id)
    if (active.revision if active else 0) != expected_revision:
        raise Conflict("These rules were changed in the meantime", reason="STALE_VERSION")
    published = {(r.scope, r.scope_id): (rule_store.values_of(r), its) for r, its in await rule_store.published(session)}
    published[changed] = (values, region)
    for sets in combinations(published, changed):
        if scope != "GLOBAL" and sets[-1] is values:
            # It would have no effect, so whoever sets it is mistaken about what applies.
            wider = rule_store.combine(sets[:-1])
            for name in MINIMUM_AGES:
                if name in values and values[name] < getattr(wider, name):
                    raise _contradiction(f"{name} cannot be below the {getattr(wider, name)} of the wider scope")
        require_consistent(sets)
    revision = await rule_store.add(session, scope, scope_id, values, reason=reason, author_account_id=uuid.UUID(author),
                                    region=region)
    await audit.record(session, audit_pb2.AUDIT_OPERATION_RULES_PUBLISHED, actor=author, target=str(revision.revision_id),
                       reason=reason, organization_ids=[scope_id] if scope == "ORGANIZATION" else [])
    await messaging.publish(session, events_pb2.RulesChanged(rules_revision=revision.revision))
    return revision
