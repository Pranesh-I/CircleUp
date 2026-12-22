"""MediaService RPC handlers. The contract is proto/circleup/media/v1/media.proto.

Override a method to implement it. Methods that are not overridden return
UNIMPLEMENTED. Raise circleup_grpc errors for expected failures.
"""
from __future__ import annotations

from circleup.media.v1 import media_pb2_grpc


class MediaService(media_pb2_grpc.MediaServiceServicer):
    pass
