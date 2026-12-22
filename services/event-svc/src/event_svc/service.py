"""EventService RPC handlers. The contract is proto/circleup/event/v1/event.proto.

Override a method to implement it. Methods that are not overridden return
UNIMPLEMENTED. Raise circleup_grpc errors for expected failures.
"""
from __future__ import annotations

from circleup.event.v1 import event_pb2_grpc


class EventService(event_pb2_grpc.EventServiceServicer):
    pass
