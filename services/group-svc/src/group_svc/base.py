"""What every part of the GroupService handlers shares."""
from __future__ import annotations

from circleup.group.v1 import group_pb2_grpc
from circleup_grpc import Unavailable

from .app import Dependencies
from .store import Store


class Methods(group_pb2_grpc.GroupServiceServicer):
    def __init__(self, dependencies: Dependencies | None = None) -> None:
        self._dependencies = dependencies
        self._store = Store(dependencies.rules) if dependencies else None

    @property
    def _deps(self) -> Dependencies:
        if self._dependencies is None:
            raise Unavailable("The service is starting")
        return self._dependencies

    @property
    def _groups(self) -> Store:
        if self._store is None:
            raise Unavailable("The service is starting")
        return self._store
