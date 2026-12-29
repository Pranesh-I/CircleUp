"""The audit log. An entry commits together with the action it describes, or the action does not happen."""
from __future__ import annotations

import datetime as dt
import uuid
from collections.abc import Collection
from typing import Any

from sqlalchemy import ARRAY, Text, literal, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.common.v1 import audit_pb2, events_pb2
from circleup.group.v1 import group_pb2
from circleup_events import Handler

from . import SERVICE_NAME
from .models import AuditEntry, Group
from .store import Position, parse_id


def operation_name(operation: Any) -> str:
    """Refuses a missing or unknown operation."""
    if not operation:
        raise ValueError("an audit entry needs an operation")
    return audit_pb2.AuditOperation.Name(operation).removeprefix("AUDIT_OPERATION_")


async def record(session: AsyncSession, operation: int, *, actor: str, target: str, reason: str,
                 organization_ids: Collection[str] = (), report_id: str = "") -> None:
    """Record an action of this service."""
    session.add(AuditEntry(entry_id=uuid.uuid4(), operation=operation_name(operation), actor_account_id=actor, target_id=target,
                           reason=reason, producer=SERVICE_NAME, organization_ids=sorted(organization_ids), report_id=report_id))
    await session.flush()


async def receive(session: AsyncSession, event: events_pb2.DomainEvent) -> None:
    """Store an action of another service, once per event."""
    action, organizations = event.audit_recorded, set(event.audit_recorded.organization_ids)
    group_id = parse_id(action.group_id)
    if group_id:  # an action of a group owner: that group's organization may read it
        organizations = {await session.scalar(select(Group.organization_id).where(Group.group_id == group_id))}
    session.add(AuditEntry(
        entry_id=uuid.UUID(event.event_id), operation=operation_name(action.operation), actor_account_id=action.actor_account_id,
        target_id=action.target_id, reason=action.reason, create_time=event.occur_time.ToDatetime(dt.timezone.utc),
        producer=event.producer, report_id=action.report_id, group_id=action.group_id,
        organization_ids=sorted(o for o in organizations if o)))
    await session.flush()


EVENT_HANDLERS = {"audit_recorded": Handler(apply=receive)}


async def entries(session: AsyncSession, organization_ids: Collection[str] | None, target_id: str, after: Position | None,
                  limit: int) -> list[AuditEntry]:
    """Newest first. ``organization_ids`` of None means all entries, also those of no organization."""
    query = select(AuditEntry)
    if organization_ids is not None:
        query = query.where(AuditEntry.organization_ids.op("&&")(literal(sorted(organization_ids), ARRAY(Text))))
    if target_id:
        query = query.where(AuditEntry.target_id == target_id)
    if after:
        query = query.where(tuple_(AuditEntry.create_time, AuditEntry.entry_id) < after)
    return list(await session.scalars(query.order_by(AuditEntry.create_time.desc(), AuditEntry.entry_id.desc()).limit(limit)))


def message(entry: AuditEntry) -> group_pb2.AuditEntry:
    return group_pb2.AuditEntry(
        entry_id=str(entry.entry_id), actor_account_id=entry.actor_account_id, target_id=entry.target_id, reason=entry.reason,
        operation=f"AUDIT_OPERATION_{entry.operation}", create_time=entry.create_time,
        producer=entry.producer, report_id=entry.report_id, group_id=entry.group_id)
