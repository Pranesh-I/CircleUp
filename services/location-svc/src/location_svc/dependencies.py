"""What the RPC handlers use while the service runs. The only import of Redis's client on the way to the handlers."""
from __future__ import annotations

import datetime as dt
from dataclasses import dataclass

from grpc import aio
from redis.asyncio import Redis

from . import samples
from .live import LiveHub, viewer_places
from .permissions import Permissions
from .store import Sample, Sessions
from .upkeep import Upkeep


@dataclass(frozen=True)
class Dependencies:
    sessions: Sessions
    redis: Redis
    permissions: Permissions
    hub: LiveHub
    upkeep: Upkeep

    @classmethod
    def connect(cls, sessions: Sessions, redis: Redis, group: aio.Channel, *, max_concurrent_rpcs: int) -> Dependencies:
        permissions = Permissions(group)
        hub = LiveHub(sessions, redis, permissions, viewer_places(max_concurrent_rpcs))
        return cls(sessions, redis, permissions, hub, Upkeep(sessions, redis, permissions, hub))

    async def accept(self, sample: Sample, lifetime: dt.timedelta) -> None:
        await samples.admit(self.redis, sample, lifetime)
