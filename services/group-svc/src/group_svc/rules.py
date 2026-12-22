"""Effective rules for a group. The only place that knows where rules come from.

Scoped rule revisions are not stored yet, so the approved V1 defaults apply everywhere. The task that
adds revisions implements ``RuleSource`` on them and changes ``app.py``; no other code depends on it.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

from sqlalchemy.ext.asyncio import AsyncSession

from circleup.group.v1 import group_pb2


@dataclass(frozen=True)
class EffectiveRules:
    rules: group_pb2.RuleSet
    #: Highest revision among the applicable scopes. 0 means that no revision was published.
    revision: int = 0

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


def approved_defaults() -> group_pb2.RuleSet:
    """docs/requirements/business-rules-v1.md. An absent maximum age means unbounded."""
    return group_pb2.RuleSet(
        registration_minimum_age=18,
        join_minimum_age=18,
        group_minimum_size=2,
        group_maximum_size=20,
        location_enabled=True,
        images_enabled=True,
        expenses_enabled=True,
        calls_enabled=True,
        events_enabled=True,
        accepted_image_types=[group_pb2.IMAGE_TYPE_JPEG, group_pb2.IMAGE_TYPE_PNG, group_pb2.IMAGE_TYPE_WEBP],
        maximum_image_bytes=10_000_000,
        group_storage_bytes=1_000_000_000,
        maximum_call_participants=8,
        maximum_call_duration_seconds=3600,
    )


class DefaultRules:
    """The approved V1 defaults for every scope."""

    async def effective(self, session: AsyncSession, region: str, organization_id: str | None) -> EffectiveRules:
        return EffectiveRules(approved_defaults())
