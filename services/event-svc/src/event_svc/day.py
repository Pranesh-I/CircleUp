"""Circle Day (CU-260): who is on the way to an event, who has arrived, and which time belongs to it.

Event only knows that somebody left or arrived. Where they are, the photos and the money stay with their own services,
which the apps ask for the times that are given here.
"""
from __future__ import annotations

import datetime as dt
import zoneinfo
from collections.abc import Collection
from typing import TYPE_CHECKING

from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.common.v1 import actions_pb2
from circleup.event.v1 import event_pb2 as e
from circleup_grpc import FailedPrecondition, InvalidArgument, current_actor

from . import store
from .models import Answer, Event, Journey, idempotency

if TYPE_CHECKING:
    from .app import Dependencies

#: Nobody is on the way much earlier. Until then, the button would only be pressed by mistake.
OPENS_BEFORE = dt.timedelta(hours=12)
#: How long an event without an end takes, for this purpose only.
WITHOUT_END = dt.timedelta(hours=12)
#: The preparations and the way home.
AROUND = dt.timedelta(hours=3)
#: Many people add their photos the next morning.
PHOTOS_AFTER = dt.timedelta(hours=24)
STEPS = (e.JOURNEY_STEP_NONE, e.JOURNEY_STEP_ON_THE_WAY, e.JOURNEY_STEP_ARRIVED)


def closes(event: Event) -> dt.datetime:
    return event.end_time or event.start_time + WITHOUT_END


def expenses(event: Event) -> tuple[dt.datetime, dt.datetime]:
    """The apps keep the date of an expense as noon in UTC, and an expense without a date gets the current moment.
    So this is from midnight to midnight in UTC of the days there, and longer where the event itself reaches further."""
    zone, end = zoneinfo.ZoneInfo(event.time_zone), event.end_time or event.start_time
    first, last = (dt.datetime.combine(moment.astimezone(zone).date(), dt.time(), dt.timezone.utc)
                   for moment in (event.start_time, end))
    return min(first, event.start_time - AROUND), max(last + dt.timedelta(days=1), end + AROUND)


def require_journeys(event: Event) -> None:
    store.require_open(event)
    moment = store.now()
    if moment < event.start_time - OPENS_BEFORE:
        raise FailedPrecondition("It is too early to be on the way", reason="JOURNEY_TOO_EARLY")
    if moment >= closes(event):
        raise store.not_open("The event is over")


async def take(session: AsyncSession, event: Event, account_id: str, step: int) -> None:
    """The same step again changes nothing, so the first arrival counts."""
    if step == e.JOURNEY_STEP_NONE:
        await session.execute(delete(Journey).where(Journey.event_id == event.event_id, Journey.account_id == account_id))
        return
    moment, key = store.now(), {"event_id": event.event_id, "account_id": account_id}
    unique = [Journey.event_id, Journey.account_id]
    if step == e.JOURNEY_STEP_ARRIVED:
        await session.execute(insert(Journey).values(**key, arrive_time=moment).on_conflict_do_update(
            index_elements=unique, where=Journey.arrive_time.is_(None), set_={"arrive_time": moment}))
    else:  # Also after an arrival by mistake.
        await session.execute(insert(Journey).values(**key, leave_time=moment).on_conflict_do_update(
            index_elements=unique, where=Journey.arrive_time.is_not(None),
            set_={"leave_time": func.coalesce(Journey.leave_time, moment), "arrive_time": None}))
    await store.answer(session, event, account_id, Answer.YES)


async def forget(session: AsyncSession, event: Event) -> None:
    """The event has moved to another time, so nobody is on the way to it yet."""
    await session.execute(delete(Journey).where(Journey.event_id == event.event_id))


async def view(session: AsyncSession, event: Event, members: Collection[str]) -> e.CircleDay:
    journeys = await session.scalars(select(Journey).where(
        Journey.event_id == event.event_id, Journey.account_id.in_(members)).order_by(
        Journey.arrive_time.asc().nulls_last(), Journey.leave_time, Journey.account_id).execution_options(populate_existing=True))
    spent_from, spent_before = expenses(event)
    return e.CircleDay(
        journeys=[_journey(journey) for journey in journeys],
        journey_open_time=store.stamp(event.start_time - OPENS_BEFORE), journey_close_time=store.stamp(closes(event)),
        photo_start_time=store.stamp(event.start_time - AROUND),
        photo_end_time=store.stamp(closes(event) + PHOTOS_AFTER),
        expense_start_time=store.stamp(spent_from), expense_end_time=store.stamp(spent_before))


def _journey(journey: Journey) -> e.Journey:
    return e.Journey(
        account_id=journey.account_id,
        step=e.JOURNEY_STEP_ARRIVED if journey.arrive_time else e.JOURNEY_STEP_ON_THE_WAY,
        leave_time=store.stamp(journey.leave_time) if journey.leave_time else None,
        arrive_time=store.stamp(journey.arrive_time) if journey.arrive_time else None)


class DayMethods:
    _deps: Dependencies

    async def GetCircleDay(self, request, context):
        access = await self._deps.group.authorize(
            current_actor().account_id, request.group_id, actions_pb2.ACTION_EVENT_VIEW)
        async with self._deps.sessions() as session:
            event = await store.find(session, request.group_id, request.event_id)
            return e.GetCircleDayResponse(day=await view(session, event, access.members))

    async def SetJourney(self, request, context):
        account_id = current_actor().account_id
        if request.step not in STEPS:
            raise InvalidArgument("step must be NONE, ON_THE_WAY or ARRIVED")
        access = await self._deps.group.authorize(account_id, request.group_id, actions_pb2.ACTION_EVENT_RSVP)

        async def go() -> e.SetJourneyResponse:
            # Shared, like an answer: people do not wait for each other, but never slip into a cancelled event.
            event = await store.find(session, request.group_id, request.event_id, share=True)
            require_journeys(event)
            await take(session, event, account_id, request.step)
            return e.SetJourneyResponse(day=await view(session, event, access.members))

        async with self._deps.sessions.begin() as session:
            return await idempotency.run(session, request, e.SetJourneyResponse, go, group_id=store.key(request.group_id))
