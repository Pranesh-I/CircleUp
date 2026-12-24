"""Fakes of the services that Group sends requests to and that are not built yet, served over real mTLS."""
from __future__ import annotations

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
