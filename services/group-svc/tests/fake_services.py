"""Fakes of the services that Group sends requests to and that are not built yet, served over real mTLS."""
from __future__ import annotations

from circleup.call.v1 import call_pb2, call_pb2_grpc
from circleup.location.v1 import location_pb2, location_pb2_grpc
from circleup.notification.v1 import notification_pb2 as n
from circleup.notification.v1 import notification_pb2_grpc
from circleup_grpc import Unavailable
from circleup_grpc.context import actor_var, idempotency_key_var


class FakeNotification(notification_pb2_grpc.NotificationServiceServicer):
    def __init__(self) -> None:
        self.down = False
        #: Every request that arrived, also a refused one, and its idempotency key.
        self.asked: list[tuple[n.SendDirectMessageRequest, str | None]] = []
        self.accepted: list[n.SendDirectMessageRequest] = []

    async def SendDirectMessage(self, request, context):
        assert actor_var.get() is None, "a stored request acts for nobody"
        self.asked.append((request, idempotency_key_var.get()))
        if self.down:
            raise Unavailable("down")
        self.accepted.append(request)
        return n.SendDirectMessageResponse()


class _Revocations:
    def __init__(self) -> None:
        self.down = False
        #: Every request that arrived, also a refused one, as (group, account, reason, idempotency key).
        self.asked: list[tuple[str, str, str, str | None]] = []

    def _revoke(self, request) -> None:
        assert actor_var.get() is None, "a stored request acts for nobody"
        self.asked.append((request.group_id, request.account_id, request.reason, idempotency_key_var.get()))
        if self.down:
            raise Unavailable("down")

    def about(self, group_id: str) -> list[tuple[str, str]]:
        """(account, reason) of each request for one group, sorted. The account is empty for everybody."""
        return sorted((account, reason) for group, account, reason, _ in self.asked if group == group_id)


class FakeLocation(_Revocations, location_pb2_grpc.LocationServiceServicer):
    async def RevokeSharing(self, request, context):
        self._revoke(request)
        return location_pb2.RevokeSharingResponse(revoked_count=1)


class FakeCall(_Revocations, call_pb2_grpc.CallServiceServicer):
    async def RevokeParticipants(self, request, context):
        self._revoke(request)
        return call_pb2.RevokeParticipantsResponse(revoked_count=1)
