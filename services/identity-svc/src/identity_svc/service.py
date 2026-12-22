"""IdentityService RPC handlers. The contract is proto/circleup/identity/v1/identity.proto.

Override a method to implement it. Methods that are not overridden return
UNIMPLEMENTED. Raise circleup_grpc errors for expected failures.
"""
from __future__ import annotations

from circleup.identity.v1 import identity_pb2_grpc


class IdentityService(identity_pb2_grpc.IdentityServiceServicer):
    pass
