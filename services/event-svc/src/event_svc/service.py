"""EventService RPC handlers. The contract is proto/circleup/event/v1/event.proto.

Group decides who may do what, at the time of each request. Event decides what "own" means, what is still open,
and who hears about it. A change, its reminders and its messages are stored in one transaction.
"""
from __future__ import annotations

import logging
import uuid

import grpc
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.common.v1 import actions_pb2
from circleup.event.v1 import event_pb2 as e
from circleup_grpc import Conflict, InvalidArgument, PermissionDenied, ServiceError, current_actor
from circleup_grpc.context import idempotency_key_var

from . import outbound, paging, polls, schedule, store, values
from .app import Dependencies
from .group import Access, denied
from .models import Action, Event, Rsvp, Status, idempotency
from .polls import PollMethods

log = logging.getLogger("event_svc")

#: A change to one of these is told to the people it concerns: the event's time, its place and its start action.
MATERIAL = ("start_time", "end_time", "time_zone", "place_name", "place_address", "latitude", "longitude",
            "start_action", "call_kind")
#: What has happened already once the event has started.
BEFORE_START = ("start_time", "start_action", "call_kind", "reminder_minutes")
FIELDS = ("title", "description", "reminder_minutes", *MATERIAL)


class EventService(PollMethods):
    def __init__(self, dependencies: Dependencies | None) -> None:
        #: None only in a server without a lifespan, which can say what it offers but not do it.
        self._deps: Dependencies = dependencies  # type: ignore[assignment]

    # --- Events ---------------------------------------------------------------------------------------

    async def CreateEvent(self, request, context):
        account_id, moment = current_actor().account_id, store.now()
        action = values.action(request.start_action)
        event = Event(
            event_id=uuid.uuid4(), creator_account_id=account_id, title=values.title(request.title),
            description=values.description(request.description), time_zone=values.time_zone(request.time_zone),
            start_action=action.value, call_kind=values.kind(request.call_kind, action), status=Status.SCHEDULED.value,
            reminder_minutes=values.reminders(request.reminder_minutes_before), version=1, create_time=moment,
            **values.place(request.place))
        access = await self._deps.group.authorize(account_id, request.group_id, actions_pb2.ACTION_EVENT_CREATE)
        event.group_id, event.known_account_ids = uuid.UUID(request.group_id), sorted(access.members)

        async def create() -> e.CreateEventResponse:
            # In here: a repeated request gets its first answer, also after the event has begun.
            event.start_time = values.upcoming(request.start_time, moment)
            event.end_time = values.moment(request.end_time, "end_time") if request.HasField("end_time") else None
            values.duration(event.start_time, event.end_time)
            poll = await polls.for_event(session, request, account_id, access) if request.poll_id else None
            session.add(event)
            await session.flush()
            if poll:
                await polls.became(session, poll, event)
            await schedule.plan(session, event)
            return e.CreateEventResponse(event=await _seen(session, event, account_id, access))

        async with self._deps.sessions.begin() as session:
            return await idempotency.run(session, request, e.CreateEventResponse, create, group_id=str(event.group_id))

    async def ListEvents(self, request, context):
        account_id, size = current_actor().account_id, paging.size(request.page_size)
        after = paging.after_event(request.page_token)
        start_after = values.moment(request.start_after, "start_after") if request.HasField("start_after") else None
        start_before = values.moment(request.start_before, "start_before") if request.HasField("start_before") else None
        access = await self._deps.group.authorize(account_id, request.group_id, actions_pb2.ACTION_EVENT_VIEW)
        async with self._deps.sessions() as session:
            events = await store.page(session, uuid.UUID(request.group_id), start_after, start_before, after, size + 1)
            more, events = len(events) > size, events[:size]
            seen = await store.view(session, events, account_id, access.members)
        next_page = paging.token(events[-1].start_time.isoformat(), str(events[-1].event_id)) if more else ""
        return e.ListEventsResponse(events=seen, next_page_token=next_page)

    async def GetEvent(self, request, context):
        account_id = current_actor().account_id
        access = await self._deps.group.authorize(account_id, request.group_id, actions_pb2.ACTION_EVENT_VIEW)
        async with self._deps.sessions() as session:
            event = await store.find(session, request.group_id, request.event_id)
            return e.GetEventResponse(event=await _seen(session, event, account_id, access))

    async def UpdateEvent(self, request, context):
        account_id = current_actor().account_id
        access = await self._changer(request.group_id)

        async def update() -> e.UpdateEventResponse:
            event = await self._own(session, request, account_id, access)
            store.require_open(event)
            if request.expected_version != event.version:
                raise Conflict("The event has changed in the meantime", reason="STALE_VERSION")
            wanted = _wanted(request, event)
            different = {name for name in FIELDS if wanted[name] != getattr(event, name)}
            if event.status == Status.STARTED and different.intersection(BEFORE_START):
                raise store.not_open("The event has already started")
            if different:
                await schedule.replace(session, event, wanted["start_time"], wanted["reminder_minutes"])
                for name in different:
                    setattr(event, name, wanted[name])
                event.version += 1
                event.known_account_ids = sorted(access.members)
                if different.intersection(MATERIAL):
                    await self._tell(session, event, account_id, access, "CHANGED")
                await session.flush()
            return e.UpdateEventResponse(event=await _seen(session, event, account_id, access))

        async with self._deps.sessions.begin() as session:
            return await idempotency.run(session, request, e.UpdateEventResponse, update, group_id=_key(request.group_id))

    async def CancelEvent(self, request, context):
        account_id = current_actor().account_id
        # Also in a pending or restricted group.
        access = await self._deps.group.authorize(account_id, request.group_id, actions_pb2.ACTION_EVENT_UPDATE)

        async def cancel() -> e.CancelEventResponse:
            event = await self._own(session, request, account_id, access)
            if event.status != Status.CANCELLED:
                store.require_open(event)
                event.status, event.version = Status.CANCELLED.value, event.version + 1
                await schedule.withdraw(session, event)
                await self._tell(session, event, account_id, access, "CANCELLED")
                await session.flush()
            return e.CancelEventResponse(event=await _seen(session, event, account_id, access))

        async with self._deps.sessions.begin() as session:
            return await idempotency.run(session, request, e.CancelEventResponse, cancel, group_id=_key(request.group_id))

    # --- Start now ------------------------------------------------------------------------------------

    async def CallOrNotify(self, request, context):
        account_id, moment = current_actor().account_id, store.now()
        action = values.action(request.action)
        kind = values.kind(request.call_kind, action)
        access = await self._changer(request.group_id)
        if action is Action.CALL:
            await self._deps.group.authorize(account_id, request.group_id, actions_pb2.ACTION_CALL_START)
        group_id, key = _key(request.group_id), idempotency_key_var.get()
        # A repeated request finds the call that the first one started.
        trigger = outbound.trigger_id(account_id, group_id, key) if key else uuid.uuid4()

        async def start() -> e.CallOrNotifyResponse:
            event = await self._own(session, request, account_id, access)
            store.require_open(event)
            if event.status == Status.SCHEDULED:  # instead of at its start time
                await schedule.withdraw(session, event)
                event.status, event.version = Status.STARTED.value, event.version + 1
                event.known_account_ids = sorted(access.members)
            if kind:
                await outbound.call(session, trigger, event, account_id, kind, moment)
                told = access.members & {event.creator_account_id}
            else:
                told = access.members
            await outbound.started(session, event, str(trigger), told - {account_id})
            await session.flush()
            return e.CallOrNotifyResponse()

        async with self._deps.sessions.begin() as session:
            reply = await idempotency.run(session, request, e.CallOrNotifyResponse, start, group_id=group_id)
        if kind:
            reply.call_id = await self._ring(trigger)
        return reply

    async def _ring(self, trigger: uuid.UUID) -> str:
        """Ask Call at once, to answer with the call's ID. If that fails, the stored request is repeated."""
        try:
            async with self._deps.sessions.begin() as session:
                return await self._deps.outbound.ring(session, trigger)
        except (grpc.RpcError, ServiceError) as error:
            log.warning("the call for trigger %s is asked for again later (%s)", trigger, type(error).__name__)
            return ""

    # --- Answers --------------------------------------------------------------------------------------

    async def SetRsvp(self, request, context):
        account_id, answer = current_actor().account_id, values.answer(request.answer)
        await self._deps.group.authorize(account_id, request.group_id, actions_pb2.ACTION_EVENT_RSVP)

        async def reply() -> e.SetRsvpResponse:
            # Shared, so that answers do not wait for each other, but never slip into a cancelled event.
            event = await store.find(session, request.group_id, request.event_id, share=True)
            store.require_open(event)
            new = insert(Rsvp).values(event_id=event.event_id, account_id=account_id, answer=answer.value,
                                      answer_time=store.now())
            # The same answer again keeps the time of the first.
            await session.execute(new.on_conflict_do_update(
                index_elements=[Rsvp.event_id, Rsvp.account_id], where=Rsvp.answer != new.excluded.answer,
                set_={"answer": new.excluded.answer, "answer_time": new.excluded.answer_time}))
            stored = await session.get_one(Rsvp, (event.event_id, account_id), populate_existing=True)
            return e.SetRsvpResponse(rsvp=store.rsvp_message(stored))

        async with self._deps.sessions.begin() as session:
            return await idempotency.run(session, request, e.SetRsvpResponse, reply, group_id=_key(request.group_id))

    async def ListRsvps(self, request, context):
        size, after = paging.size(request.page_size), paging.after_account(request.page_token)
        access = await self._deps.group.authorize(
            current_actor().account_id, request.group_id, actions_pb2.ACTION_EVENT_VIEW)
        async with self._deps.sessions() as session:
            event = await store.find(session, request.group_id, request.event_id)
            rsvps = list(await session.scalars(select(Rsvp).where(
                Rsvp.event_id == event.event_id, Rsvp.account_id.in_(access.members), Rsvp.account_id > after)
                .order_by(Rsvp.account_id).limit(size + 1)))
        more, rsvps = len(rsvps) > size, rsvps[:size]
        return e.ListRsvpsResponse(rsvps=[store.rsvp_message(r) for r in rsvps],
                                   next_page_token=paging.token(rsvps[-1].account_id) if more else "")

    # --- Who may, and who hears of it -----------------------------------------------------------------

    async def _changer(self, group_id: str) -> Access:
        """For every change but a cancellation: Group also allows EVENT_UPDATE in a pending or restricted group."""
        access = await self._deps.group.authorize(current_actor().account_id, group_id, actions_pb2.ACTION_EVENT_UPDATE)
        if not access.active:
            raise denied("GROUP_NOT_ACTIVE")
        return access

    async def _own(self, session: AsyncSession, request, account_id: str, access: Access) -> Event:
        """The event, locked, if the caller created it or owns the group."""
        event = await store.find(session, request.group_id, request.event_id, lock=True)
        if not access.is_owner and event.creator_account_id != account_id:
            raise PermissionDenied("Only the event's creator or the group's owner may do this")
        return event

    async def _tell(self, session: AsyncSession, event: Event, account_id: str, access: Access, change: str) -> None:
        """The creator and everyone who answered yes or maybe, except the person who did it."""
        concerned = access.members & {event.creator_account_id, *await store.coming(session, event)}
        await outbound.changed(session, event, concerned - {account_id}, change)


def _key(group_id: str) -> str:
    """The group's ID in one spelling, so that a repeated request is recognized."""
    return str(uuid.UUID(group_id))


async def _seen(session: AsyncSession, event: Event, account_id: str, access: Access) -> e.Event:
    return (await store.view(session, [event], account_id, access.members))[0]


def _wanted(request: e.UpdateEventRequest, event: Event) -> dict:
    """The event's fields as they should become. What the request leaves out stays."""
    wanted = {name: getattr(event, name) for name in FIELDS}
    if request.HasField("title"):
        wanted["title"] = values.title(request.title)
    if request.HasField("description"):
        wanted["description"] = values.description(request.description)
    if request.HasField("place"):
        wanted |= values.place(request.place)
    if request.HasField("time_zone"):
        wanted["time_zone"] = values.time_zone(request.time_zone)
    if request.HasField("reminders"):
        wanted["reminder_minutes"] = values.reminders(request.reminders.minutes_before)
    if request.HasField("start_action"):
        wanted["start_action"] = values.action(request.start_action).value
    if request.HasField("call_kind") and not request.call_kind:
        raise InvalidArgument("call_kind is not known")
    wanted["call_kind"] = values.kind(request.call_kind, Action(wanted["start_action"]), event.call_kind)
    if request.HasField("start_time") and values.moment(request.start_time, "start_time") != event.start_time:
        wanted["start_time"] = values.upcoming(request.start_time, store.now())
    if request.HasField("end_time"):
        wanted["end_time"] = values.moment(request.end_time, "end_time")
    values.duration(wanted["start_time"], wanted["end_time"])
    return wanted
