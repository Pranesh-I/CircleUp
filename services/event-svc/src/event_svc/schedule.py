"""What happens by itself: an event's reminders and its start.

Each is a timed job (docs/domain-events.md), stored in the transaction that schedules the event. Its key names the start
time, so an event that moves gets new jobs, and one that moves back is not reminded of the same thing twice. A job
also checks the event under a lock before it acts: what no longer fits does nothing, even if it was already running.
"""
from __future__ import annotations

import datetime as dt
import uuid
from collections.abc import Mapping, Sequence

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.common.v1 import actions_pb2
from circleup_events import Job
from circleup_events.jobs import JobHandler
from circleup_grpc import FailedPrecondition, PermissionDenied

from . import outbound, store
from .group import Access, GroupClient
from .models import Action, Answer, Event, Rsvp, Status, jobs

REMIND, START = "remind", "start"
#: A service that was down for longer than this no longer announces that an event has started.
START_LIFETIME = dt.timedelta(hours=1)
#: Below PostgreSQL's deadlock check (1 s). A change holds the event and wants its jobs, a job holds itself and wants
#: the event: the job gives way and is tried again a few seconds later.
LOCK_TIMEOUT = "500ms"


class ChangedMeanwhile(Exception):
    """The event changed while Group was asked. The job is tried again."""


async def plan(session: AsyncSession, event: Event) -> None:
    """Schedule a new event's start, and those of its reminders that are still to come."""
    await _add(session, _planned(event, event.start_time, event.reminder_minutes))


async def replace(session: AsyncSession, event: Event, start: dt.datetime, reminders: Sequence[int]) -> None:
    """Move the jobs of ``event``, which is locked and still has its old values, to its new ones.

    A reminder that stays as it is keeps its job, also one that is due at this moment.
    """
    if event.status != Status.SCHEDULED:
        return
    old, new = _planned(event, event.start_time, event.reminder_minutes), _planned(event, start, reminders)
    for name, key in old.keys() - new.keys():
        await jobs.cancel(session, name, key)
    await _add(session, {job: new[job] for job in new.keys() - old.keys()})


async def withdraw(session: AsyncSession, event: Event) -> None:
    """Nothing happens by itself any more: the event is cancelled, or somebody has started it."""
    for name, key in _planned(event, event.start_time, event.reminder_minutes):
        await jobs.cancel(session, name, key)


#: Jobs by name and key, with their time and payload.
Planned = dict[tuple[str, str], tuple[dt.datetime, dict]]


async def _add(session: AsyncSession, planned: Planned) -> None:
    """A reminder whose time has already passed is left out."""
    for (name, key), (due_time, payload) in planned.items():
        if name == START or due_time > store.now():
            await jobs.schedule(session, name, key, due_time, payload)


def _planned(event: Event, start: dt.datetime, reminders: Sequence[int]) -> Planned:
    """Every job of an event that starts then."""
    key = f"{event.event_id}:{start.astimezone(dt.timezone.utc).isoformat()}"
    payload = {"event_id": str(event.event_id), "start_time": start.isoformat()}
    return {(START, key): (start, payload)} | {
        (REMIND, f"{key}:{minutes}"): (start - dt.timedelta(minutes=minutes), payload | {"minutes": minutes})
        for minutes in reminders}


class Schedule:
    def __init__(self, group: GroupClient, requests: outbound.Outbound) -> None:
        self._group, self._requests = group, requests

    def handlers(self) -> Mapping[str, JobHandler]:
        return {REMIND: self._remind, START: self._start}

    async def _remind(self, session: AsyncSession, job: Job) -> None:
        start, minutes = dt.datetime.fromisoformat(job.payload["start_time"]), job.payload["minutes"]
        event = await _still_planned(session, job)
        if event is None or minutes not in event.reminder_minutes or start <= store.now():
            return
        access = await self._look(session, event)
        # Shared: people can answer meanwhile, but a change waits until the reminder is out or has failed.
        event = await _still_planned(session, job, lock=True, share=True)
        if access is None or event is None or minutes not in event.reminder_minutes:
            return
        accounts = await reminded(session, event) & access.members
        if accounts:
            await self._requests.send(job, "NOTIFICATION_KIND_EVENT_REMINDER", str(event.group_id), accounts, start,
                                      {"event_id": str(event.event_id), "group_id": str(event.group_id)})

    async def _start(self, session: AsyncSession, job: Job) -> None:
        event = await _still_planned(session, job)
        if event is None:
            return
        version, access, caller = event.version, None, None
        if store.now() < job.due_time + START_LIFETIME:
            access = await self._look(session, event)
            if access and access.active and event.start_action == Action.CALL and await self._may_call(event):
                caller = event.creator_account_id
        event = await _still_planned(session, job, lock=True)
        if event is None:
            return
        if event.version != version:
            raise ChangedMeanwhile
        event.status, event.version = Status.STARTED.value, version + 1
        if access is None or not access.active:
            return  # nothing is triggered in a pending, restricted, suspended or closed group
        if caller and event.call_kind:
            trigger_id = outbound.trigger_id(str(event.event_id), job.payload["start_time"])
            await outbound.call(session, trigger_id, event, caller, event.call_kind, job.due_time)
        else:  # also instead of a call that its creator can no longer start (decided on 24 December 2026)
            await outbound.started(session, event, job.job_id, access.members)

    async def _may_call(self, event: Event) -> bool:
        if event.creator_account_id is None:
            return False
        try:
            await self._group.authorize(event.creator_account_id, str(event.group_id), actions_pb2.ACTION_CALL_START)
        except (PermissionDenied, FailedPrecondition):
            return False
        return True

    async def _look(self, session: AsyncSession, event: Event) -> Access | None:
        """The group now, as anybody who is known to have been in it. None if nobody of them may see the event."""
        known = [event.creator_account_id, *sorted(await store.coming(session, event)), *event.known_account_ids]
        return await self._group.look(dict.fromkeys(a for a in known if a), str(event.group_id))


async def reminded(session: AsyncSession, event: Event) -> set[str]:
    """Everyone who answered yes or maybe, and the creator unless they answered no (decided on 24 December 2026)."""
    accounts = await store.coming(session, event)
    if event.creator_account_id:
        answer = await session.scalar(select(Rsvp.answer).where(
            Rsvp.event_id == event.event_id, Rsvp.account_id == event.creator_account_id))
        if answer != Answer.NO:
            accounts.add(event.creator_account_id)
    return accounts


async def _still_planned(session: AsyncSession, job: Job, *, lock: bool = False, share: bool = False) -> Event | None:
    """The job's event, unless it has moved, started or been cancelled."""
    query = select(Event).where(Event.event_id == uuid.UUID(job.payload["event_id"]))
    if lock:
        await session.execute(select(func.set_config("lock_timeout", LOCK_TIMEOUT, True)))
        query = query.with_for_update(read=share)
    event = await session.scalar(query.execution_options(populate_existing=True))
    start = dt.datetime.fromisoformat(job.payload["start_time"])
    return event if event and event.status == Status.SCHEDULED and event.start_time == start else None
