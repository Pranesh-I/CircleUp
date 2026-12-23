"""SQLAlchemy models owned by group-svc. Migrations are generated from this metadata."""
from __future__ import annotations

import datetime as dt
import uuid
from typing import Any

from sqlalchemy import ARRAY, BigInteger, CheckConstraint, DateTime, ForeignKeyConstraint, Identity, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from circleup_db import service_base
from circleup_events import Messaging

Base: Any = service_base("group_svc")
#: Outbox and inbox. Call ``messaging.publish(session, payload)`` inside a transaction.
messaging = Messaging(Base.metadata)


_SCOPES = "scope IN ('GLOBAL', 'REGION', 'ORGANIZATION')"
_SCOPE_ID = "(scope = 'GLOBAL') = (scope_id = '')"


class RuleRevision(Base):
    """One published set of rules for one scope. A trigger refuses to change or delete it.

    The rule columns have the names of the ``RuleSet`` fields. An empty one inherits the wider scope.
    """

    __tablename__ = "rule_revisions"
    __table_args__ = (
        CheckConstraint(_SCOPES, name="scope"),
        CheckConstraint(_SCOPE_ID, name="scope_id"),
        CheckConstraint("registration_minimum_age >= 18 AND join_minimum_age >= 18", name="minimum_age"),
        CheckConstraint("registration_maximum_age >= registration_minimum_age AND join_maximum_age >= join_minimum_age "
                        "AND group_maximum_size >= group_minimum_size", name="ranges"),
        CheckConstraint("group_minimum_size >= 2 AND maximum_image_bytes > 0 AND group_storage_bytes > 0 "
                        "AND maximum_call_participants >= 2 AND maximum_call_duration_seconds > 0", name="limits"),
        # An inner scope may leave any rule out. The global one is the base and must be complete.
        CheckConstraint(
            "scope <> 'GLOBAL' OR (num_nulls(registration_minimum_age, join_minimum_age, group_minimum_size, group_maximum_size, "
            "location_enabled, images_enabled, expenses_enabled, calls_enabled, events_enabled, maximum_image_bytes, "
            "group_storage_bytes, maximum_call_participants, maximum_call_duration_seconds) = 0 "
            "AND cardinality(accepted_image_types) > 0)", name="global_is_complete"),
        CheckConstraint("accepted_image_types <@ ARRAY['JPEG', 'PNG', 'WEBP']", name="image_types"),
        # Lets active_rules prove that a pointer stays inside its own scope.
        UniqueConstraint("revision_id", "scope", "scope_id"),
    )
    revision_id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    #: One increasing sequence for all scopes.
    revision: Mapped[int] = mapped_column(BigInteger, Identity(always=True), unique=True)
    scope: Mapped[str] = mapped_column(Text)
    #: Region code or organization ID. Empty for GLOBAL.
    scope_id: Mapped[str] = mapped_column(Text, server_default="")
    reason: Mapped[str] = mapped_column(Text)
    #: Empty for the rules that came with the installation.
    author_account_id: Mapped[uuid.UUID | None]
    create_time: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    registration_minimum_age: Mapped[int | None]
    registration_maximum_age: Mapped[int | None]
    join_minimum_age: Mapped[int | None]
    join_maximum_age: Mapped[int | None]
    group_minimum_size: Mapped[int | None]
    group_maximum_size: Mapped[int | None]
    location_enabled: Mapped[bool | None]
    images_enabled: Mapped[bool | None]
    expenses_enabled: Mapped[bool | None]
    calls_enabled: Mapped[bool | None]
    events_enabled: Mapped[bool | None]
    accepted_image_types: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default="{}")
    maximum_image_bytes: Mapped[int | None] = mapped_column(BigInteger)
    group_storage_bytes: Mapped[int | None] = mapped_column(BigInteger)
    maximum_call_participants: Mapped[int | None]
    maximum_call_duration_seconds: Mapped[int | None]


class ActiveRules(Base):
    """Which revision of a scope applies now. A scope without a row adds no rules."""

    __tablename__ = "active_rules"
    __table_args__ = (
        CheckConstraint(_SCOPES, name="scope"),
        ForeignKeyConstraint(["revision_id", "scope", "scope_id"],
                             [f"group_svc.rule_revisions.{c}" for c in ("revision_id", "scope", "scope_id")]),
    )
    scope: Mapped[str] = mapped_column(Text, primary_key=True)
    scope_id: Mapped[str] = mapped_column(Text, primary_key=True, server_default="")
    revision_id: Mapped[uuid.UUID]
