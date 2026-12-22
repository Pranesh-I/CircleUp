"""GroupService RPC handlers. The contract is proto/circleup/group/v1/group.proto.

Override a method to implement it. Methods that are not overridden return
UNIMPLEMENTED. Raise circleup_grpc errors for expected failures.
"""
from __future__ import annotations

from circleup.group.v1 import group_pb2_grpc


class GroupService(group_pb2_grpc.GroupServiceServicer):
    pass
