"""CallService RPC handlers. The contract is proto/circleup/call/v1/call.proto.

Starting, joining and viewing ask Group first. Declining, leaving and the own mute state never do. Nothing waits for
LiveKit to get somebody out: the change is stored, and Upkeep repeats the removal until LiveKit confirms it.
"""
from __future__ import annotations

import datetime as dt
import logging
import uuid
from collections.abc import Sequence
from dataclasses import dataclass

import grpc
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.call.v1 import call_pb2 as c
from circleup.call.v1 import call_pb2_grpc
from circleup.common.v1 import actions_pb2 as a
from circleup_grpc import InvalidArgument, ServiceError, Unauthenticated, Unavailable, current_actor

from . import store
from .models import Call, CallParticipant
from .permissions import Grant, Permissions
from .rooms import BadWebhook, NoRooms, Rooms, RoomsError, call_of, identity, room_name
from .upkeep import Upkeep
from .values import identifier, page, page_token, timestamp

KINDS = {c.CALL_KIND_AUDIO: "AUDIO", c.CALL_KIND_VIDEO: "VIDEO"}
STATUSES = {c.CALL_STATUS_UNSPECIFIED: "", c.CALL_STATUS_RINGING: "RINGING", c.CALL_STATUS_ACTIVE: "ACTIVE",
            c.CALL_STATUS_ENDED: "ENDED"}
#: IDs of events and triggers are chosen by Event.
MAX_ID = 200

Context = grpc.aio.ServicerContext
log = logging.getLogger("call_svc.service")


@dataclass(frozen=True)
class Dependencies:
    sessions: store.Sessions
    permissions: Permissions
    rooms: Rooms
    upkeep: Upkeep
    ring_time: dt.timedelta


def _participant(row: CallParticipant) -> c.Participant:
    return c.Participant(account_id=row.account_id, status=f"PARTICIPANT_STATUS_{row.status}", audio_muted=row.audio_muted,
                         video_muted=row.video_muted, join_time=timestamp(row.join_time))


def _call(row: Call, people: Sequence[CallParticipant]) -> c.Call:
    return c.Call(call_id=str(row.call_id), group_id=str(row.group_id), initiator_account_id=row.initiator_account_id,
                  kind=f"CALL_KIND_{row.kind}", status=f"CALL_STATUS_{row.status}", participants=map(_participant, people),
                  maximum_participants=row.maximum_participants, start_time=timestamp(row.start_time),
                  end_deadline=timestamp(row.end_deadline), end_time=timestamp(row.end_time), event_id=row.event_id or "")


async def _full(session: AsyncSession, row: Call) -> c.Call:
    return _call(row, (await store.people(session, [row.call_id]))[row.call_id])


class CallService(call_pb2_grpc.CallServiceServicer):
    def __init__(self, dependencies: Dependencies | None = None) -> None:
        self._dependencies = dependencies

    @property
    def _d(self) -> Dependencies:
        if self._dependencies is None:
            raise Unavailable("Call is starting")
        return self._dependencies

    async def _checked(self, account_id: str, group_id: uuid.UUID, action: a.Action) -> tuple[dt.datetime, Grant]:
        """Group's answer, and the database's time before the question. A lease counts from there."""
        async with store.transaction(self._d.sessions) as session:
            checked_from = await store.database_time(session)
        return checked_from, await self._d.permissions.require(account_id, str(group_id), action)

    def _require_rooms(self) -> None:
        if isinstance(self._d.rooms, NoRooms):
            raise Unavailable("Calls are not available")

    async def StartCall(self, request: c.StartCallRequest, context: Context) -> c.StartCallResponse:
        account_id, group_id = current_actor().account_id, identifier(request.group_id, "group_id")
        return c.StartCallResponse(call=await self._start(account_id, group_id, request.kind))

    async def StartEventCall(self, request: c.StartEventCallRequest, context: Context) -> c.StartEventCallResponse:
        group_id = identifier(request.group_id, "group_id")
        if not request.account_id:
            raise InvalidArgument("account_id is required")
        for name in ("event_id", "trigger_id"):
            if not 0 < len(getattr(request, name)) <= MAX_ID:
                raise InvalidArgument(f"{name} is not valid")
        trigger = store.Trigger(request.event_id, request.trigger_id)
        return c.StartEventCallResponse(call=await self._start(request.account_id, group_id, request.kind, trigger))

    async def _start(self, account_id: str, group_id: uuid.UUID, kind: c.CallKind,
                     trigger: store.Trigger | None = None) -> c.Call:
        if kind not in KINDS:
            raise InvalidArgument("kind must be audio or video")
        self._require_rooms()
        checked_from, grant = await self._checked(account_id, group_id, a.ACTION_CALL_START)
        async with store.transaction(self._d.sessions) as session:
            row = await store.start(session, group_id, account_id, KINDS[kind], grant.members, grant.limits,
                                    self._d.ring_time, checked_from, trigger)
            return await _full(session, row)

    async def ListCalls(self, request: c.ListCallsRequest, context: Context) -> c.ListCallsResponse:
        account_id, group_id = current_actor().account_id, identifier(request.group_id, "group_id")
        size, after = page(request.page_size, request.page_token)
        if request.status not in STATUSES:
            raise InvalidArgument("status is not valid")
        await self._d.permissions.require(account_id, str(group_id), a.ACTION_CALL_VIEW)
        async with store.transaction(self._d.sessions) as session:
            found = await store.listed(session, group_id, STATUSES[request.status], size, after)
            rows = found[:size]
            people = await store.people(session, [row.call_id for row in rows])
        return c.ListCallsResponse(
            calls=[_call(row, people[row.call_id]) for row in rows],
            next_page_token=page_token((rows[-1].start_time, rows[-1].call_id)) if len(found) > size else "")

    async def GetCall(self, request: c.GetCallRequest, context: Context) -> c.GetCallResponse:
        account_id, group_id = current_actor().account_id, identifier(request.group_id, "group_id")
        call_id = identifier(request.call_id, "call_id")
        await self._d.permissions.require(account_id, str(group_id), a.ACTION_CALL_VIEW)
        async with store.transaction(self._d.sessions) as session:
            return c.GetCallResponse(call=await _full(session, await store.get(session, group_id, call_id)))

    async def JoinCall(self, request: c.JoinCallRequest, context: Context) -> c.JoinCallResponse:
        account_id, group_id = current_actor().account_id, identifier(request.group_id, "group_id")
        call_id = identifier(request.call_id, "call_id")
        self._require_rooms()
        checked_from, grant = await self._checked(account_id, group_id, a.ACTION_CALL_JOIN)
        async with store.transaction(self._d.sessions) as session:
            is_open = await store.prepare(session, group_id, call_id, grant.limits)
        self._d.upkeep.changed()  # current limits may have ended the call or a seat
        if not is_open:
            raise store.call_ended()
        room = room_name(call_id)
        try:
            await self._d.rooms.create(room)
        except RoomsError as error:
            log.warning("LiveKit did not open a room (%s)", error)
            raise Unavailable("Calls are temporarily unavailable") from None
        try:
            async with store.transaction(self._d.sessions) as session:
                row, seat = await store.join(session, group_id, call_id, account_id, checked_from)
                call = await _full(session, row)
        except ServiceError:
            self._d.upkeep.look_at(call_id)  # the room may have been opened again after the call's end
            raise
        token = self._d.rooms.token(room, identity(account_id, seat.seat_id), video=row.kind == "VIDEO")
        return c.JoinCallResponse(call=call, server_url=self._d.rooms.server_url, access_token=token.value,
                                  token_expire_time=timestamp(token.expire_time),
                                  join_with_media_off=row.event_id is not None)

    async def DeclineCall(self, request: c.DeclineCallRequest, context: Context) -> c.DeclineCallResponse:
        account_id, group_id = current_actor().account_id, identifier(request.group_id, "group_id")
        async with store.transaction(self._d.sessions) as session:
            await store.decline(session, group_id, identifier(request.call_id, "call_id"), account_id)
        self._d.upkeep.changed()
        return c.DeclineCallResponse()

    async def LeaveCall(self, request: c.LeaveCallRequest, context: Context) -> c.LeaveCallResponse:
        account_id, group_id = current_actor().account_id, identifier(request.group_id, "group_id")
        async with store.transaction(self._d.sessions) as session:
            await store.leave(session, group_id, identifier(request.call_id, "call_id"), account_id)
        self._d.upkeep.changed()
        return c.LeaveCallResponse()

    async def EndCall(self, request: c.EndCallRequest, context: Context) -> c.EndCallResponse:
        account_id, group_id = current_actor().account_id, identifier(request.group_id, "group_id")
        call_id = identifier(request.call_id, "call_id")
        try:
            owner = (await self._d.permissions.require(account_id, str(group_id), a.ACTION_CALL_END)).owner
        except Unavailable:
            # Without Group, the person who started the call can still end it (OPEN-06).
            async with store.transaction(self._d.sessions) as session:
                if (await store.get(session, group_id, call_id)).initiator_account_id != account_id:
                    raise
            owner = False
        async with store.transaction(self._d.sessions) as session:
            call = await _full(session, await store.end(session, group_id, call_id, account_id, owner=owner))
        self._d.upkeep.changed()
        return c.EndCallResponse(call=call)

    async def SetMediaState(self, request: c.SetMediaStateRequest, context: Context) -> c.SetMediaStateResponse:
        account_id, group_id = current_actor().account_id, identifier(request.group_id, "group_id")
        async with store.transaction(self._d.sessions) as session:
            row = await store.set_media(session, group_id, identifier(request.call_id, "call_id"), account_id,
                                        audio_muted=request.audio_muted, video_muted=request.video_muted)
            return c.SetMediaStateResponse(participant=_participant(row))

    async def RevokeParticipants(self, request: c.RevokeParticipantsRequest, context: Context) -> c.RevokeParticipantsResponse:
        if not request.group_id and not request.account_id:
            raise InvalidArgument("group_id or account_id is required")
        group_id = identifier(request.group_id, "group_id") if request.group_id else None
        async with store.transaction(self._d.sessions) as session:
            calls = await store.calls_of(session, group_id, request.account_id)
        count = 0
        for call_id in calls:
            async with store.transaction(self._d.sessions) as session:
                count += await store.revoke(session, call_id, request.account_id)
        self._d.upkeep.changed()
        return c.RevokeParticipantsResponse(revoked_count=count)

    async def HandleProviderEvent(self, request: c.HandleProviderEventRequest,
                                  context: Context) -> c.HandleProviderEventResponse:
        """A webhook only says that something happened in a room. What is true there is then read from LiveKit, so a
        late, repeated or reordered webhook cannot bring back an earlier state."""
        try:
            notice = self._d.rooms.webhook(request.body, request.authorization)
        except BadWebhook as error:
            log.warning("a webhook was refused (%s)", error)
            raise Unauthenticated("The webhook is not signed by LiveKit") from None
        async with store.transaction(self._d.sessions) as session:
            is_new = await store.is_new_event(session, notice.event_id)
        if is_new and (call_id := call_of(notice.room)):
            self._d.upkeep.look_at(call_id)
        return c.HandleProviderEventResponse()
