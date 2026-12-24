"""The audit log. An entry commits together with the action it describes, or the action does not happen."""
from __future__ import annotations

import uuid
from collections.abc import Collection
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from circleup.common.v1 import audit_pb2

from . import SERVICE_NAME
from .models import AuditEntry


def operation_name(operation: Any) -> str:
    """Refuses a missing or unknown operation."""
    if not operation:
        raise ValueError("an audit entry needs an operation")
    return audit_pb2.AuditOperation.Name(operation).removeprefix("AUDIT_OPERATION_")


async def record(session: AsyncSession, operation: int, *, actor: str, target: str, reason: str,
                 organization_ids: Collection[str] = ()) -> None:
    """Record an action of this service."""
    session.add(AuditEntry(entry_id=uuid.uuid4(), operation=operation_name(operation), actor_account_id=actor, target_id=target,
                           reason=reason, producer=SERVICE_NAME, organization_ids=sorted(organization_ids)))
    await session.flush()
