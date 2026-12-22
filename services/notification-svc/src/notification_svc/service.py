"""NotificationService RPC handlers. The contract is proto/circleup/notification/v1/notification.proto.

Override a method to implement it. Methods that are not overridden return
UNIMPLEMENTED. Raise circleup_grpc errors for expected failures.
"""
from __future__ import annotations

from circleup.notification.v1 import notification_pb2_grpc


class NotificationService(notification_pb2_grpc.NotificationServiceServicer):
    pass
