"""The Redis side of accepted samples: names, encoding and admission (CU-069).

A sample waits in the stream until the worker has stored it. Coordinates are only in the stream entry.
"""
from __future__ import annotations

import asyncio
import datetime as dt
import json
import logging
import uuid

from redis.asyncio import Redis
from redis.exceptions import RedisError, WatchError

from circleup_grpc import Conflict, Unavailable

from .store import Sample
from .values import Place, in_range

STREAM, GROUP = "loc:ingest", "loc-persist"
#: Tells every location-svc process what to read again. It carries IDs, never coordinates.
CHANNEL = "loc:fanout:changed"
#: Shorter than the caller's deadline, so that the client gets a clear answer.
ADMIT_TIMEOUT = 2.0
NOTIFY_TIMEOUT = 0.5

log = logging.getLogger("location_svc.samples")


def encode(sample: Sample) -> str:
    place = sample.place
    return json.dumps([str(sample.session_id), str(sample.group_id), sample.account_id, sample.sequence, place.latitude,
                       place.longitude, place.accuracy_meters, place.capture_time.timestamp()], separators=(",", ":"))


def decode(text: str) -> Sample:
    """Raise ValueError for anything that ``encode`` did not write."""
    try:
        session_id, group_id, account_id, sequence, latitude, longitude, accuracy, captured = json.loads(text)
        place = Place(float(latitude), float(longitude), float(accuracy), dt.datetime.fromtimestamp(captured, dt.UTC))
        if not in_range(place.latitude, place.longitude, place.accuracy_meters) or not 0 < sequence < 2**63:
            raise ValueError
        return Sample(uuid.UUID(session_id), uuid.UUID(group_id), str(account_id), int(sequence), place)
    except (ValueError, TypeError, AttributeError, OverflowError, OSError):
        raise ValueError("not a sample") from None


async def admit(redis: Redis, sample: Sample, lifetime: dt.timedelta) -> None:
    """Queue ``sample`` unless this sequence was accepted before. Raises Unavailable if Redis did not confirm it."""
    try:
        async with asyncio.timeout(ADMIT_TIMEOUT):
            await _admit(redis, sample, max(1, int(lifetime.total_seconds() * 1000)))
    except (RedisError, OSError, TimeoutError) as error:
        log.warning("a sample was not accepted (%s)", type(error).__name__)
        raise Unavailable("The position was not accepted; send it again") from None


async def _admit(redis: Redis, sample: Sample, lifetime_ms: int) -> None:
    key = f"loc:dedup:{sample.session_id}"
    async with redis.pipeline(transaction=True) as pipe:
        while True:
            try:
                await pipe.watch(key)
                known = int(await pipe.get(key) or 0)
                if known == sample.sequence:
                    return  # a repeat, or this very sample if the answer to EXEC was lost
                if known > sample.sequence:
                    raise Conflict("A newer position was already accepted", reason="STALE_SEQUENCE")
                pipe.multi()
                pipe.set(key, sample.sequence, px=lifetime_ms)
                pipe.xadd(STREAM, {"sample": encode(sample)})
                await pipe.execute()
                return
            except WatchError:
                continue  # another sample of this session was accepted at the same time, or the connection was lost


async def notify(redis: Redis, groups: set[str], *, recheck: bool = False) -> None:
    """Say that committed state changed. Losing this is harmless: every process also reads twice a second."""
    if not groups and not recheck:
        return
    try:
        async with asyncio.timeout(NOTIFY_TIMEOUT):
            await redis.publish(CHANNEL, json.dumps({"groups": sorted(groups), "recheck": recheck}))
    except (RedisError, OSError, TimeoutError) as error:
        log.warning("a change was not announced (%s)", type(error).__name__)
