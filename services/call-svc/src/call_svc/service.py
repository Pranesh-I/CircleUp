"""CallService RPC handlers. The contract is proto/circleup/call/v1/call.proto.

Override a method to implement it. Methods that are not overridden return
UNIMPLEMENTED. Raise circleup_grpc errors for expected failures.
"""
from __future__ import annotations

from circleup.call.v1 import call_pb2_grpc


class CallService(call_pb2_grpc.CallServiceServicer):
    pass
