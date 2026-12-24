"""Delivery as timed jobs: into the app's list."""
from __future__ import annotations

import datetime as dt
import uuid
from collections.abc import Mapping
from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from circleup_events import Job
from circleup_events.jobs import JobHandler

from . import store
from .models import Notification, NotificationState
from .peers import GroupClient, IdentityClient
from .providers import Providers


@dataclass(frozen=True)
class Work:
    group: GroupClient
    identity: IdentityClient
    providers: Providers

    def handlers(self) -> Mapping[str, JobHandler]:
        return {store.FAN_OUT: self.fan_out}

    async def fan_out(self, session: AsyncSession, job: Job) -> None:
        """Put an accepted notification into the list. Repeated if Group does not answer."""
        notification = await session.get(Notification, uuid.UUID(job.payload["notification_id"]), with_for_update=True)
        if notification is None or notification.state != NotificationState.ACCEPTED:
            return
        allowed = _in_time(notification.expire_time) and await self._may_see(notification)
        if not _in_time(notification.expire_time):  # also if Group took too long
            notification.state = NotificationState.EXPIRED.value
            return
        if not allowed:
            notification.state = NotificationState.SKIPPED.value
            return
        # Last, so that hardly any time passes until the commit makes it visible.
        notification.state, notification.deliver_time = NotificationState.DELIVERED.value, store.now()

    async def _may_see(self, notification: Notification) -> bool:
        return notification.group_id is None or await self.group.may_see(notification.account_id, str(notification.group_id))


def _in_time(limit: dt.datetime | None) -> bool:
    return limit is None or store.now() < limit
