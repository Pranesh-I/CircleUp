"""LocationService RPC handlers. The contract is proto/circleup/location/v1/location.proto.

Override a method to implement it. Methods that are not overridden return
UNIMPLEMENTED. Raise circleup_grpc errors for expected failures.
"""
from __future__ import annotations

from circleup.location.v1 import location_pb2_grpc


class LocationService(location_pb2_grpc.LocationServiceServicer):
    pass
