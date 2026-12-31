"""Event's own database. What changes an event does so under a lock on its row, one after the other."""
from __future__ import annotations

import datetime as dt
import uuid
from collections import Counter
from collections.abc import Collection, Sequence

from google.protobuf.timestamp_pb2 import Timestamp
from sqlalchemy import select, tuple_
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.event.v1 import event_pb2 as e
from circleup_grpc import FailedPrecondition, NotFound

from .models import Answer, Event, Rsvp, Status
from .paging import Position
from .values import ACTIONS, ANSWERS, KINDS

COMING = (Answer.YES.value, Answer.MAYBE.value)

_ACTIONS = {name.value: number for number, name in ACTIONS.items()}
_KINDS = {name.value: number for number, name in KINDS.items()}
_ANSWERS = {name.value: number for number, name in ANSWERS.items()}
_STATUSES = {Status.SCHEDULED.value: e.EVENT_STATUS_SCHEDULED, Status.STARTED.value: e.EVENT_STATUS_STARTED,
             Status.CANCELLED.value: e.EVENT_STATUS_CANCELLED}


def now() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


def parse_id(value: str) -> uuid.UUID | None:
    try:
        return uuid.UUID(value)
    except ValueError:
        return None


def ended(event: Event) -> bool:
    return event.end_time is not None and event.end_time <= now()


def require_open(event: Event) -> None:
    if event.status == Status.CANCELLED or ended(event):
        raise not_open("The event is cancelled or over")


def not_open(message: str) -> FailedPrecondition:
    return FailedPrecondition(message, reason="EVENT_NOT_OPEN")


async def find(session: AsyncSession, group_id: str, event_id: str, *, lock: bool = False, share: bool = False) -> Event:
    """The group's event as it is now. ``lock``: for a change. ``share``: nobody may change it meanwhile."""
    group, event = parse_id(group_id), parse_id(event_id)
    query = select(Event).where(Event.event_id == event, Event.group_id == group).execution_options(populate_existing=True)
    if lock or share:
        query = query.with_for_update(read=not lock)
    found = await session.scalar(query) if group and event else None
    if found is None:
        raise NotFound("There is no such event in this group")
    return found


async def page(session: AsyncSession, group_id: uuid.UUID, start_after: dt.datetime | None, start_before: dt.datetime | None,
               after: Position | None, limit: int) -> list[Event]:
    """The earliest first."""
    query = select(Event).where(Event.group_id == group_id)
    if start_after:
        query = query.where(Event.start_time > start_after)
    if start_before:
        query = query.where(Event.start_time < start_before)
    if after:
        query = query.where(tuple_(Event.start_time, Event.event_id) > after)
    return list(await session.scalars(query.order_by(Event.start_time, Event.event_id).limit(limit)))


def key(group_id: str) -> str:
    """The group's ID in one spelling, so that a repeated request is recognized."""
    return str(uuid.UUID(group_id))


async def answer(session: AsyncSession, event: Event, account_id: str, given: Answer) -> None:
    """The same answer again keeps the time of the first."""
    new = insert(Rsvp).values(event_id=event.event_id, account_id=account_id, answer=given.value, answer_time=now())
    await session.execute(new.on_conflict_do_update(
        index_elements=[Rsvp.event_id, Rsvp.account_id], where=Rsvp.answer != new.excluded.answer,
        set_={"answer": new.excluded.answer, "answer_time": new.excluded.answer_time}))


async def coming(session: AsyncSession, event: Event) -> set[str]:
    """Everyone who answered yes or maybe."""
    return set(await session.scalars(select(Rsvp.account_id).where(
        Rsvp.event_id == event.event_id, Rsvp.answer.in_(COMING))))


async def view(session: AsyncSession, events: Sequence[Event], account_id: str, members: Collection[str]) -> list[e.Event]:
    """Events as ``account_id`` sees them. The answers of people who have left are not counted."""
    counts: dict[uuid.UUID, Counter[str]] = {event.event_id: Counter() for event in events}
    mine: dict[uuid.UUID, str] = {}
    answers = await session.execute(select(Rsvp.event_id, Rsvp.account_id, Rsvp.answer).where(
        Rsvp.event_id.in_(counts), Rsvp.account_id.in_(members)))
    for event_id, account, answer in answers:
        counts[event_id][answer] += 1
        if account == account_id:
            mine[event_id] = answer
    return [_message(event, counts[event.event_id], mine.get(event.event_id)) for event in events]


def stamp(value: dt.datetime) -> Timestamp:
    result = Timestamp()
    result.FromDatetime(value)
    return result


def rsvp_message(rsvp: Rsvp) -> e.Rsvp:
    return e.Rsvp(account_id=rsvp.account_id, answer=_ANSWERS[rsvp.answer], answer_time=stamp(rsvp.answer_time))


def _message(event: Event, counts: Counter[str], mine: str | None) -> e.Event:
    place = None
    if event.place_name or event.place_address or event.latitude is not None:
        place = e.Place(name=event.place_name, address=event.place_address,
                        latitude=event.latitude, longitude=event.longitude)
    status = _STATUSES[event.status]
    if status != e.EVENT_STATUS_CANCELLED and ended(event):
        status = e.EVENT_STATUS_ENDED
    return e.Event(
        event_id=str(event.event_id), group_id=str(event.group_id), title=event.title, description=event.description,
        place=place, start_time=stamp(event.start_time), end_time=stamp(event.end_time) if event.end_time else None,
        time_zone=event.time_zone, status=status, start_action=_ACTIONS[event.start_action],
        reminder_minutes_before=event.reminder_minutes, creator_account_id=event.creator_account_id or "",
        rsvp_counts=e.RsvpCounts(yes=counts["YES"], no=counts["NO"], maybe=counts["MAYBE"]),
        my_rsvp=_ANSWERS[mine] if mine else e.RSVP_ANSWER_UNSPECIFIED, version=event.version,
        call_kind=_KINDS[event.call_kind] if event.call_kind else None)
