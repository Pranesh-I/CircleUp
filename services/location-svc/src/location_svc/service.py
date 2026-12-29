"""LocationService RPC handlers. The contract is proto/circleup/location/v1/location.proto.

Starting, viewing and adding a pin ask Group first. Stopping and deleting one's own pin never do.
"""
from __future__ import annotations

import datetime as dt
from collections.abc import AsyncIterator
from contextlib import aclosing
from typing import TYPE_CHECKING

import grpc

from circleup.common.v1 import actions_pb2 as a
from circleup.location.v1 import location_pb2 as l
from circleup.location.v1 import location_pb2_grpc
from circleup_grpc import FailedPrecondition, InvalidArgument, Unavailable, current_actor

from . import store, values
from .models import LocationPin, SharingSession
from .permissions import LIVE

if TYPE_CHECKING:
    from .dependencies import Dependencies

DURATIONS = {l.SHARING_DURATION_FIFTEEN_MINUTES: dt.timedelta(minutes=15), l.SHARING_DURATION_ONE_HOUR: dt.timedelta(hours=1),
             l.SHARING_DURATION_FOUR_HOURS: dt.timedelta(hours=4)}
MAX_SEQUENCE = 2**63 - 1

Context = grpc.aio.ServicerContext


def _session(row: SharingSession) -> l.SharingSession:
    return l.SharingSession(session_id=str(row.session_id), group_id=str(row.group_id), account_id=row.account_id,
                            status=f"SHARING_STATUS_{row.status}",
                            start_time=values.timestamp(row.start_time), expire_time=values.timestamp(row.expire_time))


def _pin(row: LocationPin) -> l.Pin:
    place = values.Place(row.latitude, row.longitude, row.accuracy_meters, row.capture_time)
    return l.Pin(pin_id=str(row.pin_id), group_id=str(row.group_id), account_id=row.account_id, position=place.message(),
                 label=row.label, expire_time=values.timestamp(row.expire_time))


class LocationService(location_pb2_grpc.LocationServiceServicer):
    def __init__(self, dependencies: Dependencies | None = None) -> None:
        self._dependencies = dependencies

    @property
    def _d(self) -> Dependencies:
        if self._dependencies is None:
            raise Unavailable("Location is starting")
        return self._dependencies

    async def RevokeSharing(self, request: l.RevokeSharingRequest, context: Context) -> l.RevokeSharingResponse:
        if not request.group_id and not request.account_id:
            raise InvalidArgument("group_id or account_id is required")
        group_id = values.identifier(request.group_id, "group_id") if request.group_id else None
        async with store.transaction(self._d.sessions) as session:
            ended = await store.revoke(session, group_id, request.account_id or None)
        # Viewers lose access too: every process asks Group again now.
        await self._d.upkeep.announce(ended, recheck=True)
        return l.RevokeSharingResponse(revoked_count=len(ended))

    async def WatchLiveLocations(self, request: l.WatchLiveLocationsRequest,
                                 context: Context) -> AsyncIterator[l.WatchLiveLocationsResponse]:
        account_id, group_id = current_actor().account_id, str(values.identifier(request.group_id, "group_id"))
        async with aclosing(self._d.hub.watch(account_id, group_id)) as changes:
            async for change in changes:
                yield change

    async def StartSharing(self, request: l.StartSharingRequest, context: Context) -> l.StartSharingResponse:
        account_id, group_id = current_actor().account_id, values.identifier(request.group_id, "group_id")
        if request.duration not in DURATIONS:
            raise InvalidArgument("duration must be 15 minutes, 1 hour or 4 hours")
        if not request.consent:
            raise FailedPrecondition("Agree to share your location first", reason="CONSENT_REQUIRED")
        async with store.transaction(self._d.sessions) as session:
            checked_from = await store.database_time(session)
        await self._d.permissions.require(account_id, str(group_id), a.ACTION_LOCATION_SHARE)
        async with store.transaction(self._d.sessions) as session:
            row = await store.start(session, group_id, account_id, DURATIONS[request.duration], checked_from)
        await self._d.upkeep.announce({str(group_id)})
        return l.StartSharingResponse(session=_session(row))

    async def ListMySharing(self, request: l.ListMySharingRequest, context: Context) -> l.ListMySharingResponse:
        account_id = current_actor().account_id
        async with store.transaction(self._d.sessions) as session:
            rows = await store.mine(session, account_id)
        return l.ListMySharingResponse(sessions=map(_session, rows))

    async def StopSharing(self, request: l.StopSharingRequest, context: Context) -> l.StopSharingResponse:
        account_id, group_id = current_actor().account_id, values.identifier(request.group_id, "group_id")
        session_id = values.identifier(request.session_id, "session_id")
        async with store.transaction(self._d.sessions) as session:
            row = await store.stop(session, group_id, session_id, account_id)
        await self._d.upkeep.announce({str(group_id)})
        return l.StopSharingResponse(session=_session(row))

    async def PublishPosition(self, request: l.PublishPositionRequest, context: Context) -> l.PublishPositionResponse:
        account_id, group_id = current_actor().account_id, values.identifier(request.group_id, "group_id")
        session_id = values.identifier(request.session_id, "session_id")
        if not 0 < request.sequence <= MAX_SEQUENCE:
            raise InvalidArgument("sequence must be positive")
        async with store.transaction(self._d.sessions) as session:
            sharing, now = await store.sharing(session, group_id, session_id, account_id)
        place = values.place(request.position, now)
        if place.capture_time < sharing.start_time - values.CLOCK_LEEWAY:
            raise InvalidArgument("capture_time is before this session, which the consent does not cover")
        await self._d.accept(store.Sample(session_id, group_id, account_id, request.sequence, place), sharing.expire_time - now)
        return l.PublishPositionResponse(accepted_sequence=request.sequence)

    async def GetLiveLocations(self, request: l.GetLiveLocationsRequest, context: Context) -> l.GetLiveLocationsResponse:
        account_id, group_id = current_actor().account_id, values.identifier(request.group_id, "group_id")
        await self._d.permissions.require(account_id, str(group_id), LIVE)
        async with store.transaction(self._d.sessions) as session:
            rows = await store.positions(session, [group_id])
        return l.GetLiveLocationsResponse(locations=[row.message() for row in rows])

    async def CreatePin(self, request: l.CreatePinRequest, context: Context) -> l.CreatePinResponse:
        account_id, group_id = current_actor().account_id, values.identifier(request.group_id, "group_id")
        place, label = values.place(request.position, dt.datetime.now(dt.UTC)), values.label(request.label)
        await self._d.permissions.require(account_id, str(group_id), a.ACTION_PIN_CREATE)
        async with store.transaction(self._d.sessions) as session:
            row = await store.add_pin(session, group_id, account_id, place, label)
        return l.CreatePinResponse(pin=_pin(row))

    async def ListPins(self, request: l.ListPinsRequest, context: Context) -> l.ListPinsResponse:
        account_id, group_id = current_actor().account_id, values.identifier(request.group_id, "group_id")
        await self._d.permissions.require(account_id, str(group_id), a.ACTION_LOCATION_VIEW)
        async with store.transaction(self._d.sessions) as session:
            rows = await store.pins(session, group_id)
        return l.ListPinsResponse(pins=map(_pin, rows))

    async def DeletePin(self, request: l.DeletePinRequest, context: Context) -> l.DeletePinResponse:
        account_id, group_id = current_actor().account_id, values.identifier(request.group_id, "group_id")
        pin_id = values.identifier(request.pin_id, "pin_id")
        async with store.transaction(self._d.sessions) as session:
            await store.delete_pin(session, group_id, pin_id, account_id)
        return l.DeletePinResponse()
