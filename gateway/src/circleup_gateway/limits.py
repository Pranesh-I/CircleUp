"""How much one person may ask for (CU-227).

Each person has a bucket that holds half a minute's requests and fills steadily. It is counted after the sign-in was
checked, because an address says little: everybody who uses the web app comes from the web server, and a whole house can
share one. The numbers are in memory, so each gateway process counts for itself and a restart forgets them.

This does not stop a flood from people who are not signed in. That is the work of what stands in front of the gateway.
"""
from __future__ import annotations

import logging
import math
import time
from collections.abc import Callable

from .errors import ApiError

log = logging.getLogger("circleup_gateway.limits")

#: Full buckets are forgotten once there are so many. A forgotten one starts full, so nothing changes for that person.
TIDY_AT = 10_000


class RequestLimits:
    def __init__(self, per_minute: int, *, clock: Callable[[], float] = time.monotonic) -> None:
        self._rate, self._size, self._clock = per_minute / 60, per_minute / 2, clock
        #: Requests that are left, and when that was so.
        self._buckets: dict[str, tuple[float, float]] = {}
        self._tidy_at = TIDY_AT

    def count(self, person: str) -> None:
        """Count one request, or refuse it. A refused one costs nothing."""
        now = self._clock()
        left, since = self._buckets.get(person, (self._size, now))
        left = min(self._size, left + (now - since) * self._rate)
        if left < 1:
            log.warning("a person asks for too much")
            raise ApiError(429, "RESOURCE_EXHAUSTED", "RESOURCE_EXHAUSTED", "Too many requests. Wait a moment and try again",
                           retry_after=math.ceil((1 - left) / self._rate))
        self._buckets[person] = left - 1, now
        if len(self._buckets) > self._tidy_at:
            self._tidy(now)

    def _tidy(self, now: float) -> None:
        self._buckets = {person: (left, since) for person, (left, since) in self._buckets.items()
                         if left + (now - since) * self._rate < self._size}
        self._tidy_at = max(TIDY_AT, 2 * len(self._buckets))
