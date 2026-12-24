"""Every change of sharing sessions, positions and pins in PostgreSQL.

Whoever changes a session, or a position, first locks the session's row. Rows are locked in the order of their
IDs, so the service and the worker cannot block each other. Time is the database's, taken after the lock.
"""
from __future__ import annotations

import datetime as dt
import logging
import uuid
from collections.abc import AsyncIterator, Iterable, Sequence
from contextlib import asynccontextmanager
from dataclasses import dataclass

from sqlalchemy import ColumnElement, and_, case, delete, func, insert, or_, select, update
from sqlalchemy.dialects.postgresql import insert as upsert
from sqlalchemy.exc import DBAPIError
from sqlalchemy.exc import TimeoutError as PoolTimeout
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from circleup.location.v1 import location_pb2 as l
from circleup_grpc import FailedPrecondition, NotFound, ResourceExhausted, Unavailable

from .models import EXPIRED, REVOKED, STOPPED, LatestPosition, LocationPin, SharingSession
from .permissions import LEASE_SECONDS, unconfirmed
from .values import CLOCK_LEEWAY, Place, timestamp

LEASE = dt.timedelta(seconds=LEASE_SECONDS)
PIN_LIFETIME = dt.timedelta(hours=24)
#: Pins that one member may have in one group at the same time.
MAX_PINS = 20

Sessions = async_sessionmaker[AsyncSession]
log = logging.getLogger("location_svc.store")
S, P, Pin = SharingSession, LatestPosition, LocationPin
now = func.clock_timestamp
OPEN = S.end_time.is_(None)


def live() -> ColumnElement[bool]:
    """The only definition of a session whose position may be stored or shown."""
    return and_(OPEN, S.expire_time > now(), S.lease_until > now())


@asynccontextmanager
async def transaction(sessions: Sessions) -> AsyncIterator[AsyncSession]:
    """A transaction whose failures say "unavailable". The driver's own error could contain coordinates."""
    try:
        async with sessions.begin() as session:
            yield session
    except (DBAPIError, PoolTimeout, OSError) as error:
        log.warning("the database did not finish a transaction (%s)", type(error).__name__)
        raise Unavailable("Location is temporarily unavailable") from None


@dataclass(frozen=True)
class Live:
    session_id: str
    group_id: str
    account_id: str
    sequence: int
    place: Place
    expire_time: dt.datetime
    #: Seconds, when the row was read, until the session's lease or time ends.
    remaining: float

    def message(self) -> l.LiveLocation:
        return l.LiveLocation(account_id=self.account_id, session_id=self.session_id, position=self.place.message(),
                              expire_time=timestamp(self.expire_time))


@dataclass(frozen=True)
class Sample:
    session_id: uuid.UUID
    group_id: uuid.UUID
    account_id: str
    sequence: int
    place: Place


async def database_time(session: AsyncSession) -> dt.datetime:
    return (await session.execute(select(now()))).scalar_one()


async def _end(session: AsyncSession, which: ColumnElement[bool], status: ColumnElement[str]) -> list[str]:
    """End open sessions and delete their positions at once. Returns the group of each."""
    rows = (await session.execute(select(S.session_id, S.group_id).where(OPEN, which).order_by(S.session_id)
                                  .with_for_update())).all()
    if rows:
        ids = [row.session_id for row in rows]
        await session.execute(update(S).where(S.session_id.in_(ids)).values(status=status, end_time=now())
                              .execution_options(synchronize_session=False))
        await session.execute(delete(P).where(P.session_id.in_(ids)).execution_options(synchronize_session=False))
    return [str(row.group_id) for row in rows]


async def start(session: AsyncSession, group_id: uuid.UUID, account_id: str, duration: dt.timedelta,
                checked_from: dt.datetime) -> SharingSession:
    """Start sharing. ``checked_from`` is the database's time before Group was asked."""
    await session.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(f"share:{group_id}:{account_id}", 0))))
    # A new consent replaces the earlier one. The member never has two sessions in one group.
    await _end(session, and_(S.group_id == group_id, S.account_id == account_id), _natural_end(STOPPED))
    begin = await database_time(session)
    if checked_from + LEASE <= begin:
        raise unconfirmed()
    row = (await session.execute(insert(S).values(
        session_id=uuid.uuid4(), group_id=group_id, account_id=account_id, consent_time=begin, start_time=begin,
        expire_time=begin + duration, lease_until=checked_from + LEASE).returning(S))).scalar_one()
    return row


def _natural_end(otherwise: str) -> ColumnElement[str]:
    return case((S.expire_time <= now(), EXPIRED), else_=otherwise)


async def stop(session: AsyncSession, group_id: uuid.UUID, session_id: uuid.UUID, account_id: str) -> SharingSession:
    """Stop the member's own session. Repeating it, or stopping an ended session, changes nothing."""
    own = and_(S.session_id == session_id, S.group_id == group_id, S.account_id == account_id)
    await _end(session, own, _natural_end(STOPPED))
    row = (await session.execute(select(S).where(own))).scalar_one_or_none()
    if row is None:
        raise NotFound("No such sharing session")
    return row


async def revoke(session: AsyncSession, group_id: uuid.UUID | None, account_id: str | None) -> list[str]:
    """End the sessions of a group, of an account, or of an account in a group. Returns the group of each."""
    which = [S.group_id == group_id] if group_id else []
    if account_id:
        which.append(S.account_id == account_id)
    return await _end(session, and_(*which), _natural_end(REVOKED))


async def end_lapsed(session: AsyncSession) -> list[str]:
    """End sessions whose time or lease is over."""
    return await _end(session, or_(S.expire_time <= now(), S.lease_until <= now()), _natural_end(REVOKED))


async def delete_expired_pins(session: AsyncSession) -> None:
    await session.execute(delete(Pin).where(Pin.expire_time <= now()).execution_options(synchronize_session=False))


async def mine(session: AsyncSession, account_id: str) -> Sequence[SharingSession]:
    return (await session.execute(select(S).where(S.account_id == account_id, live()).order_by(S.start_time))).scalars().all()


async def due_leases(session: AsyncSession, renew_seconds: float) -> tuple[dt.datetime, list[tuple[uuid.UUID, str, str]]]:
    """Sessions last checked more than ``renew_seconds`` ago, and the time from which this check counts."""
    started = await database_time(session)
    rows = await session.execute(select(S.session_id, S.account_id, S.group_id).where(
        live(), S.lease_until <= started + LEASE - dt.timedelta(seconds=renew_seconds)))
    return started, [(row.session_id, row.account_id, str(row.group_id)) for row in rows]


async def renew(session: AsyncSession, ids: Iterable[uuid.UUID], started: dt.datetime) -> None:
    """Extend leases that are still running. A lease that ended stays ended."""
    locked = (await session.execute(select(S.session_id).where(S.session_id.in_(list(ids)), live())
                                    .order_by(S.session_id).with_for_update())).scalars().all()
    await session.execute(update(S).where(S.session_id.in_(locked), S.lease_until > now(), S.lease_until < started + LEASE)
                          .values(lease_until=started + LEASE).execution_options(synchronize_session=False))


async def revoke_sessions(session: AsyncSession, ids: Iterable[uuid.UUID]) -> list[str]:
    return await _end(session, S.session_id.in_(list(ids)), _natural_end(REVOKED))


async def sharing(session: AsyncSession, group_id: uuid.UUID, session_id: uuid.UUID,
                  account_id: str) -> tuple[SharingSession, dt.datetime]:
    """The member's own live session and the current time, before a sample is accepted."""
    row = (await session.execute(select(S, live().label("live"), now().label("at")).where(
        S.session_id == session_id, S.group_id == group_id, S.account_id == account_id))).one_or_none()
    if row is None:
        raise NotFound("No such sharing session")
    if not row.live:
        raise FailedPrecondition("Sharing has ended", reason="SHARING_ENDED")
    return row[0], row.at


async def store(session: AsyncSession, samples: Iterable[Sample]) -> set[str]:
    """Store the newest sample of each session that is still live. Returns the groups whose positions changed.

    A replayed or older sample changes nothing, and neither does one of a session that has ended.
    """
    newest: dict[uuid.UUID, Sample] = {}
    for sample in samples:
        if sample.session_id not in newest or newest[sample.session_id].sequence < sample.sequence:
            newest[sample.session_id] = sample
    # The lock first, then the condition: a stop that committed while this waited is seen.
    await session.execute(select(S.session_id).where(S.session_id.in_(newest)).order_by(S.session_id).with_for_update())
    rows = (await session.execute(select(S.session_id, S.group_id, S.account_id, S.start_time)
                                  .where(S.session_id.in_(newest), live()))).all()
    accepted = [s for row in rows if (s := newest[row.session_id]).group_id == row.group_id
                and s.account_id == row.account_id and s.place.capture_time >= row.start_time - CLOCK_LEEWAY]
    if not accepted:
        return set()
    statement = upsert(P).values([{
        "session_id": s.session_id, "sequence": s.sequence, "latitude": s.place.latitude, "longitude": s.place.longitude,
        "accuracy_meters": s.place.accuracy_meters, "capture_time": s.place.capture_time} for s in accepted])
    new = statement.excluded
    changed = (await session.execute(statement.on_conflict_do_update(index_elements=[P.session_id], set_={
        "sequence": new.sequence, "latitude": new.latitude, "longitude": new.longitude,
        "accuracy_meters": new.accuracy_meters, "capture_time": new.capture_time, "store_time": now(),
    }, where=P.sequence < new.sequence).returning(P.session_id))).scalars().all()
    return {str(newest[session_id].group_id) for session_id in changed}


async def positions(session: AsyncSession, group_ids: Iterable[uuid.UUID]) -> list[Live]:
    """Committed positions of live sessions."""
    remaining = func.extract("epoch", func.least(S.expire_time, S.lease_until) - now())
    rows = await session.execute(select(P, S.group_id, S.account_id, S.expire_time, remaining.label("remaining"))
                                 .join(S, S.session_id == P.session_id)
                                 .where(S.group_id.in_(list(group_ids)), live()).order_by(S.start_time))
    return [Live(str(p.session_id), str(group), account, p.sequence,
                 Place(p.latitude, p.longitude, p.accuracy_meters, p.capture_time), expires, float(left))
            for p, group, account, expires, left in rows]


async def add_pin(session: AsyncSession, group_id: uuid.UUID, account_id: str, place: Place, label: str) -> LocationPin:
    await session.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(f"pin:{group_id}:{account_id}", 0))))
    created = await database_time(session)
    count = (await session.execute(select(func.count()).select_from(Pin).where(
        Pin.group_id == group_id, Pin.account_id == account_id, Pin.expire_time > created))).scalar_one()
    if count >= MAX_PINS:
        raise ResourceExhausted(f"At most {MAX_PINS} pins at a time; delete one first")
    return (await session.execute(insert(Pin).values(
        pin_id=uuid.uuid4(), group_id=group_id, account_id=account_id, latitude=place.latitude, longitude=place.longitude,
        accuracy_meters=place.accuracy_meters, capture_time=place.capture_time, label=label, create_time=created,
        expire_time=created + PIN_LIFETIME).returning(Pin))).scalar_one()


async def pins(session: AsyncSession, group_id: uuid.UUID) -> Sequence[LocationPin]:
    return (await session.execute(select(Pin).where(Pin.group_id == group_id, Pin.expire_time > now())
                                  .order_by(Pin.create_time))).scalars().all()


async def delete_pin(session: AsyncSession, group_id: uuid.UUID, pin_id: uuid.UUID, account_id: str) -> None:
    found = (await session.execute(delete(Pin).where(
        Pin.pin_id == pin_id, Pin.group_id == group_id, Pin.account_id == account_id, Pin.expire_time > now())
        .returning(Pin.pin_id))).first()
    if found is None:
        # The same answer for someone else's pin.
        raise NotFound("You have no such pin")
