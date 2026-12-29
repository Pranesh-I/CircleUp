"""Every change of calls, participants and seats in PostgreSQL.

Whoever admits, removes or ends first locks the call's row, so these happen one after the other for each call.
Time is the database's, taken after the lock. LiveKit is never asked inside a transaction: a seat that ended here
stays taken (``cut_time`` is empty) until LiveKit confirmed that its holder is out.
"""
from __future__ import annotations

import datetime as dt
import logging
import uuid
from collections.abc import AsyncIterator, Collection, Iterable, Mapping, Sequence
from contextlib import asynccontextmanager
from dataclasses import dataclass

from sqlalchemy import ColumnElement, and_, delete, exists, func, or_, select, tuple_, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import DBAPIError
from sqlalchemy.exc import TimeoutError as PoolTimeout
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from circleup.common.v1 import audit_pb2, events_pb2
from circleup_grpc import FailedPrecondition, InvalidArgument, NotFound, PermissionDenied, ResourceExhausted, Unavailable

from .models import (
    ACTIVE,
    DECLINED,
    ENDED,
    JOINED,
    LEFT,
    MAX_SEATS,
    REMOVED,
    RINGING,
    Call,
    CallParticipant,
    CallSeat,
    CallTrigger,
    ProviderEvent,
    jobs,
    messaging,
)
from .permissions import LEASE_SECONDS, Limits, unconfirmed
from .rooms import TOKEN_LIFETIME
from .values import Position

LEASE = dt.timedelta(seconds=LEASE_SECONDS)
#: A little longer than the token lives, so that a connection at the last moment is seen first.
CONNECT_TIME = TOKEN_LIFETIME + dt.timedelta(seconds=5)
#: An app that lost its network may come back within this time and keeps its seat.
ABSENCE = dt.timedelta(seconds=10)
#: Longer than the lifetime of a webhook's signature.
KEEP_EVENTS = dt.timedelta(hours=1)

RING, ENDED_NOTICE = "ring", "call_ended"

Sessions = async_sessionmaker[AsyncSession]
log = logging.getLogger("call_svc.store")
now = func.clock_timestamp
OPEN_SEAT = CallSeat.end_time.is_(None)
OPEN_CALL = Call.end_time.is_(None)


@asynccontextmanager
async def transaction(sessions: Sessions) -> AsyncIterator[AsyncSession]:
    """A transaction whose failures say "unavailable"."""
    try:
        async with sessions.begin() as session:
            yield session
    except (DBAPIError, PoolTimeout, OSError) as error:
        log.warning("the database did not finish a transaction (%s)", type(error).__name__)
        raise Unavailable("Calls are temporarily unavailable") from None


async def database_time(session: AsyncSession) -> dt.datetime:
    return (await session.execute(select(now()))).scalar_one()


def call_ended() -> FailedPrecondition:
    return FailedPrecondition("The call has ended", reason="CALL_ENDED")


async def _lock(session: AsyncSession, call_id: uuid.UUID, group_id: uuid.UUID | None = None) -> Call | None:
    which = [Call.call_id == call_id] + ([Call.group_id == group_id] if group_id else [])
    return (await session.execute(select(Call).where(*which).with_for_update()
                                  .execution_options(populate_existing=True))).scalar_one_or_none()


async def _locked(session: AsyncSession, call_id: uuid.UUID, group_id: uuid.UUID) -> Call:
    call = await _lock(session, call_id, group_id)
    if call is None:
        raise NotFound("No such call")
    return call


async def _open_seats(session: AsyncSession, call: Call) -> list[CallSeat]:
    """Longest seated first. People who joined at the same moment are ordered by account ID."""
    rows = (await session.execute(select(CallSeat).where(CallSeat.call_id == call.call_id, OPEN_SEAT)
                                  .order_by(CallSeat.seat_id).with_for_update()
                                  .execution_options(populate_existing=True))).scalars().all()
    return sorted(rows, key=lambda seat: (seat.reserve_time, seat.account_id))


async def _set_status(session: AsyncSession, call: Call, accounts: Collection[str], status: str) -> None:
    await session.execute(update(CallParticipant).where(
        CallParticipant.call_id == call.call_id, CallParticipant.account_id.in_(accounts)).values(status=status)
        .execution_options(synchronize_session=False))


async def _anybody_ringing(session: AsyncSession, call: Call) -> bool:
    return bool(await session.scalar(select(exists().where(
        CallParticipant.call_id == call.call_id, CallParticipant.status == RINGING))))


# Ending

async def _end_call(session: AsyncSession, call: Call, reason: str, at: dt.datetime, status: str = LEFT) -> int:
    """End the call for everybody. Returns how many people were seated."""
    seats = await _open_seats(session, call)
    for seat in seats:
        seat.end_time, seat.end_reason = at, reason
    await _set_status(session, call, [seat.account_id for seat in seats], status)
    call.status, call.end_time, call.end_reason = ENDED, at, reason
    if await _anybody_ringing(session, call):
        await jobs.schedule(session, ENDED_NOTICE, str(call.call_id), at, {"call_id": str(call.call_id)})
    return len(seats)


async def _end_seats(session: AsyncSession, call: Call, seats: Sequence[CallSeat], status: str, reason: str,
                     at: dt.datetime) -> None:
    if not seats:
        return
    for seat in seats:
        seat.end_time, seat.end_reason = at, reason
    await _set_status(session, call, [seat.account_id for seat in seats], status)
    # People who were invited by an event may still come while it rings.
    if (call.event_id is None or call.ring_until <= at) and not await _open_seats(session, call):
        await _end_call(session, call, "EMPTY", at)


async def _why_over(session: AsyncSession, call: Call, at: dt.datetime) -> str:
    if call.end_deadline <= at:
        return "DEADLINE"
    if call.ring_until <= at:
        if call.status == RINGING:
            return "NO_ANSWER"
        if not await _open_seats(session, call):
            return "EMPTY"
    return ""


async def _apply(session: AsyncSession, call: Call, limits: Limits, at: dt.datetime) -> None:
    """Follow the group's current limits. The most recently joined people leave first."""
    if limits.revision < call.rules_revision:
        return
    call.rules_revision, call.maximum_participants = limits.revision, limits.participants
    call.end_deadline = call.start_time + dt.timedelta(seconds=limits.seconds)
    if call.end_deadline <= at:
        await _end_call(session, call, "DEADLINE", at)
        return
    seats = await _open_seats(session, call)
    await _end_seats(session, call, seats[limits.participants:], REMOVED, "LIMIT", at)


async def limit(session: AsyncSession, call_id: uuid.UUID, limits: Limits) -> None:
    call = await _lock(session, call_id)
    if call is not None and call.status != ENDED:
        await _apply(session, call, limits, await database_time(session))


# Starting

@dataclass(frozen=True)
class Trigger:
    event_id: str
    trigger_id: str


async def start(session: AsyncSession, group_id: uuid.UUID, account_id: str, kind: str, members: Iterable[str],
                limits: Limits, ring: dt.timedelta, checked_from: dt.datetime, trigger: Trigger | None = None) -> Call:
    """Ring the group, or return the open call. ``checked_from`` is the database's time before Group was asked."""
    await session.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(f"call:{group_id}", 0))))
    if trigger is not None:
        earlier = await session.get(CallTrigger, (group_id, trigger.event_id, trigger.trigger_id))
        if earlier is not None:
            return await session.get_one(Call, earlier.call_id)
    open_id = await session.scalar(select(Call.call_id).where(Call.group_id == group_id, OPEN_CALL))
    call = await _lock(session, open_id) if open_id else None
    at = await database_time(session)
    if checked_from + LEASE <= at:
        raise unconfirmed()
    if call is not None and call.status != ENDED and (reason := await _why_over(session, call, at)):
        await _end_call(session, call, reason, at)
    if call is not None and call.status == ENDED:
        await session.flush()
        call = None
    created, key = call is None, ""
    if call is None:
        call = Call(call_id=uuid.uuid4(), group_id=group_id, initiator_account_id=account_id, kind=kind, status=RINGING,
                    event_id=trigger.event_id if trigger else None, maximum_participants=limits.participants,
                    rules_revision=limits.revision, start_time=at, ring_until=at + ring,
                    end_deadline=at + dt.timedelta(seconds=limits.seconds), room_open=False)
        session.add(call)
        await session.flush()
        key = str(call.call_id)
    elif trigger is not None:
        # The event rings those who are not in the call that is already going on.
        call.ring_until = max(call.ring_until, at + ring)
        key = f"{call.call_id}:{trigger.event_id}:{trigger.trigger_id}"
    if trigger is not None:
        session.add(CallTrigger(group_id=group_id, event_id=trigger.event_id, trigger_id=trigger.trigger_id,
                                call_id=call.call_id))
    if created or trigger is not None:
        # An event's call has nobody in it, not even the person who planned it.
        rung = sorted(set(members) - ({account_id} if trigger is None else set()))
        if rung:
            await session.execute(insert(CallParticipant).values(
                [{"call_id": call.call_id, "account_id": m, "status": RINGING} for m in rung])
                .on_conflict_do_update(index_elements=["call_id", "account_id"], set_={"status": RINGING},
                                       where=CallParticipant.status != JOINED))
            await jobs.schedule(session, RING, key, at, {"call_id": str(call.call_id)})
    return call


# Admission

async def prepare(session: AsyncSession, group_id: uuid.UUID, call_id: uuid.UUID, limits: Limits) -> bool:
    """Before a room is opened in LiveKit: note that it may exist. False if the call has ended."""
    call = await _locked(session, call_id, group_id)
    if call.status == ENDED:
        return False
    at = await database_time(session)
    await _apply(session, call, limits, at)
    if call.status != ENDED and (reason := await _why_over(session, call, at)):
        await _end_call(session, call, reason, at)
    if call.status == ENDED:
        return False
    call.room_open = True
    return True


async def join(session: AsyncSession, group_id: uuid.UUID, call_id: uuid.UUID, account_id: str,
               checked_from: dt.datetime) -> tuple[Call, CallSeat]:
    """Reserve a seat, or keep the one that the person has."""
    call = await _locked(session, call_id, group_id)
    at = await database_time(session)
    if checked_from + LEASE <= at:
        raise unconfirmed()
    if call.status == ENDED or call.end_deadline <= at:
        raise call_ended()
    lease = checked_from + LEASE
    taken = (await session.execute(select(CallSeat).where(CallSeat.call_id == call_id, CallSeat.cut_time.is_(None))
                                   .order_by(CallSeat.seat_id).with_for_update()
                                   .execution_options(populate_existing=True))).scalars().all()
    seat = next((s for s in taken if s.account_id == account_id and s.end_time is None), None)
    if seat is not None and seat.lease_until > at:
        seat.lease_until = max(seat.lease_until, lease)
        seat.connect_deadline = at + CONNECT_TIME
        return call, seat
    if seat is not None:
        # Its lease ran out a moment ago. It ends like any other, and this is a new admission.
        seat.end_time, seat.end_reason = at, "LEASE"
        await session.flush()
    numbers = {s.number for s in taken}
    if len(numbers) >= call.maximum_participants:
        raise ResourceExhausted("The call is full", reason="CALL_FULL")
    seat = CallSeat(seat_id=uuid.uuid4(), call_id=call_id, account_id=account_id,
                    number=min(set(range(1, MAX_SEATS + 1)) - numbers), reserve_time=at,
                    connect_deadline=at + CONNECT_TIME, lease_until=lease)
    session.add(seat)
    values = {"status": JOINED, "join_time": at, "audio_muted": call.event_id is not None,
              "video_muted": call.event_id is not None or call.kind == "AUDIO"}
    await session.execute(insert(CallParticipant).values(call_id=call_id, account_id=account_id, **values)
                          .on_conflict_do_update(index_elements=["call_id", "account_id"], set_=values))
    if call.status == RINGING and (call.event_id is not None or account_id != call.initiator_account_id):
        call.status = ACTIVE
    return call, seat


# What people do in a call. None of it needs Group.

async def decline(session: AsyncSession, group_id: uuid.UUID, call_id: uuid.UUID, account_id: str) -> None:
    call = await _locked(session, call_id, group_id)
    person = await session.get(CallParticipant, (call_id, account_id))
    if person is None:
        raise NotFound("No such call")
    if call.status == ENDED or person.status != RINGING:
        return
    person.status = DECLINED
    if call.status == RINGING and call.event_id is None and not await _anybody_ringing(session, call):
        await _end_call(session, call, "NO_ANSWER", await database_time(session))


async def leave(session: AsyncSession, group_id: uuid.UUID, call_id: uuid.UUID, account_id: str) -> None:
    """Always possible. Repeating it changes nothing."""
    call = await _locked(session, call_id, group_id)
    if account_id != call.initiator_account_id and await session.get(CallParticipant, (call_id, account_id)) is None:
        raise NotFound("No such call")
    if call.status == ENDED:
        return
    at, seats = await database_time(session), await _open_seats(session, call)
    await _end_seats(session, call, [s for s in seats if s.account_id == account_id], LEFT, "LEFT", at)
    if not seats and account_id == call.initiator_account_id and call.event_id is None:
        await _end_call(session, call, "EMPTY", at)  # hung up before the own connection stood


async def set_media(session: AsyncSession, group_id: uuid.UUID, call_id: uuid.UUID, account_id: str, *,
                    audio_muted: bool, video_muted: bool) -> CallParticipant:
    call = await _locked(session, call_id, group_id)
    if call.status == ENDED:
        raise call_ended()
    if call.kind == "AUDIO" and not video_muted:
        raise InvalidArgument("This is an audio call")
    seated = await session.scalar(select(exists().where(
        CallSeat.call_id == call_id, CallSeat.account_id == account_id, OPEN_SEAT, CallSeat.lease_until > now())))
    if not seated:
        raise FailedPrecondition("Join the call first")
    person = await session.get_one(CallParticipant, (call_id, account_id))
    person.audio_muted, person.video_muted = audio_muted, video_muted
    return person


async def end(session: AsyncSession, group_id: uuid.UUID, call_id: uuid.UUID, account_id: str, *, owner: bool) -> Call:
    """End the call for everybody: the person who started it, or the owner, which is audited."""
    call = await _locked(session, call_id, group_id)
    own = call.initiator_account_id == account_id
    if not own and not owner:
        raise PermissionDenied("Only the person who started the call or the group owner can end it")
    if call.status != ENDED:
        if not own:
            await messaging.publish(session, events_pb2.AuditRecorded(
                operation=audit_pb2.AUDIT_OPERATION_CALL_ENDED_BY_OWNER, actor_account_id=account_id,
                target_id=str(call_id), group_id=str(group_id)))
        await _end_call(session, call, "ENDED", await database_time(session))
    return call


# Reading

async def get(session: AsyncSession, group_id: uuid.UUID, call_id: uuid.UUID) -> Call:
    call = (await session.execute(select(Call).where(Call.call_id == call_id, Call.group_id == group_id))).scalar_one_or_none()
    if call is None:
        raise NotFound("No such call")
    return call


async def listed(session: AsyncSession, group_id: uuid.UUID, status: str, size: int, after: Position | None) -> Sequence[Call]:
    """Newest first, one more than ``size`` if there is a next page."""
    which: list[ColumnElement[bool]] = [Call.group_id == group_id]
    if status:
        which.append(Call.status == status)
    if after:
        which.append(tuple_(Call.start_time, Call.call_id) < tuple_(*after))
    return (await session.execute(select(Call).where(*which).order_by(Call.start_time.desc(), Call.call_id.desc())
                                  .limit(size + 1))).scalars().all()


async def people(session: AsyncSession, call_ids: Collection[uuid.UUID]) -> dict[uuid.UUID, list[CallParticipant]]:
    found: dict[uuid.UUID, list[CallParticipant]] = {call_id: [] for call_id in call_ids}
    for row in (await session.execute(select(CallParticipant).where(CallParticipant.call_id.in_(call_ids))
                                      .order_by(CallParticipant.join_time.asc().nulls_last(),
                                                CallParticipant.account_id))).scalars():
        found[row.call_id].append(row)
    return found


# Revocation, leases and time limits

async def calls_of(session: AsyncSession, group_id: uuid.UUID | None, account_id: str) -> Sequence[uuid.UUID]:
    """Open calls of a group, of an account, or of an account in a group."""
    which: list[ColumnElement[bool]] = [OPEN_CALL]
    if group_id:
        which.append(Call.group_id == group_id)
    if account_id:
        which.append(or_(Call.initiator_account_id == account_id, exists().where(
            CallParticipant.call_id == Call.call_id, CallParticipant.account_id == account_id)))
    return (await session.execute(select(Call.call_id).where(*which).order_by(Call.call_id))).scalars().all()


async def revoke(session: AsyncSession, call_id: uuid.UUID, account_id: str) -> int:
    """Remove one person, or end the call if ``account_id`` is empty. Returns how many lost a seat."""
    call = await _lock(session, call_id)
    if call is None or call.status == ENDED:
        return 0
    at = await database_time(session)
    if not account_id:
        return await _end_call(session, call, "REVOKED", at, REMOVED)
    seats = await _open_seats(session, call)
    mine = [seat for seat in seats if seat.account_id == account_id]
    await session.execute(update(CallParticipant).where(
        CallParticipant.call_id == call_id, CallParticipant.account_id == account_id, CallParticipant.status == RINGING)
        .values(status=REMOVED).execution_options(synchronize_session=False))
    await _end_seats(session, call, mine, REMOVED, "REVOKED", at)
    if not seats and account_id == call.initiator_account_id and call.event_id is None:
        await _end_call(session, call, "REVOKED", at)
    return len(mine)


@dataclass(frozen=True)
class DueSeat:
    seat_id: uuid.UUID
    call_id: uuid.UUID
    account_id: str
    group_id: str
    limits: Limits


async def due_leases(session: AsyncSession, renew_seconds: float) -> tuple[dt.datetime, list[DueSeat]]:
    """Seats last checked more than ``renew_seconds`` ago, and the time from which this check counts."""
    started = await database_time(session)
    seconds = func.extract("epoch", Call.end_deadline - Call.start_time)
    rows = await session.execute(select(
        CallSeat.seat_id, CallSeat.call_id, CallSeat.account_id, Call.group_id, Call.maximum_participants, seconds,
        Call.rules_revision).join(Call, Call.call_id == CallSeat.call_id).where(
        OPEN_SEAT, CallSeat.lease_until > now(),
        CallSeat.lease_until <= started + LEASE - dt.timedelta(seconds=renew_seconds)))
    return started, [DueSeat(seat, call, account, str(group), Limits(most, int(length), revision))
                     for seat, call, account, group, most, length, revision in rows]


async def renew(session: AsyncSession, ids: Collection[uuid.UUID], started: dt.datetime) -> None:
    """Extend leases that are still running. A lease that ended stays ended."""
    running = and_(OPEN_SEAT, CallSeat.lease_until > now())
    locked = (await session.execute(select(CallSeat.seat_id).where(CallSeat.seat_id.in_(ids), running)
                                    .order_by(CallSeat.seat_id).with_for_update())).scalars().all()
    await session.execute(update(CallSeat).where(CallSeat.seat_id.in_(locked), running, CallSeat.lease_until < started + LEASE)
                          .values(lease_until=started + LEASE).execution_options(synchronize_session=False))


async def refuse(session: AsyncSession, call_id: uuid.UUID, ids: Collection[uuid.UUID]) -> None:
    """End the seats that Group no longer allows."""
    call = await _lock(session, call_id)
    if call is not None and call.status != ENDED:
        seats = [seat for seat in await _open_seats(session, call) if seat.seat_id in ids]
        await _end_seats(session, call, seats, REMOVED, "REFUSED", await database_time(session))


def _gone() -> ColumnElement[bool]:
    """Seats of people who never came or stayed away."""
    return and_(OPEN_SEAT, or_(CallSeat.absent_since <= now() - ABSENCE,
                               and_(CallSeat.connect_time.is_(None), CallSeat.connect_deadline <= now())))


async def end_leases(session: AsyncSession) -> None:
    """End every seat whose lease has run out. When Group is down these are all seats of all calls at once, so this is one
    transaction, whatever their number. A call that somebody else is changing is left for the next time."""
    lapsed = and_(OPEN_SEAT, CallSeat.lease_until <= now())
    calls = (await session.execute(select(Call.call_id).where(
        OPEN_CALL, exists().where(CallSeat.call_id == Call.call_id, lapsed))
        .order_by(Call.call_id).with_for_update(skip_locked=True))).scalars().all()
    if not calls:
        return
    at = await database_time(session)
    # A lease that has run out is never extended, so nothing can change these seats any more.
    seats = (await session.execute(select(CallSeat.seat_id, CallSeat.call_id, CallSeat.account_id).where(
        CallSeat.call_id.in_(calls), OPEN_SEAT, CallSeat.lease_until <= at)
        .order_by(CallSeat.seat_id).with_for_update())).all()
    await session.execute(update(CallSeat).where(CallSeat.seat_id.in_([s.seat_id for s in seats]))
                          .values(end_time=at, end_reason="LEASE").execution_options(synchronize_session=False))
    await session.execute(update(CallParticipant).where(
        tuple_(CallParticipant.call_id, CallParticipant.account_id).in_([(s.call_id, s.account_id) for s in seats]))
        .values(status=REMOVED).execution_options(synchronize_session=False))
    # The same rule as in _end_seats.
    ended = (await session.execute(update(Call).where(
        Call.call_id.in_(calls), or_(Call.event_id.is_(None), Call.ring_until <= at),
        ~exists().where(CallSeat.call_id == Call.call_id, OPEN_SEAT))
        .values(status=ENDED, end_time=at, end_reason="EMPTY").returning(Call.call_id)
        .execution_options(synchronize_session=False))).scalars().all()
    ringing = (await session.execute(select(CallParticipant.call_id).distinct().where(
        CallParticipant.call_id.in_(ended), CallParticipant.status == RINGING))).scalars().all()
    for call_id in ringing:
        await jobs.schedule(session, ENDED_NOTICE, str(call_id), at, {"call_id": str(call_id)})


async def overdue(session: AsyncSession) -> Sequence[uuid.UUID]:
    """Open calls that have reached a time limit, or in which somebody is gone. Leases are not included."""
    seated = exists().where(CallSeat.call_id == Call.call_id, OPEN_SEAT)
    return (await session.execute(select(Call.call_id).where(OPEN_CALL, or_(
        Call.end_deadline <= now(), and_(Call.ring_until <= now(), or_(Call.status == RINGING, ~seated)),
        exists().where(CallSeat.call_id == Call.call_id, _gone())))
        .order_by(Call.call_id))).scalars().all()


async def end_overdue(session: AsyncSession, call_id: uuid.UUID) -> None:
    call = await _lock(session, call_id)
    if call is None or call.status == ENDED:
        return
    seats, at = await _open_seats(session, call), await database_time(session)
    if reason := await _why_over(session, call, at):
        await _end_call(session, call, reason, at)
        return
    gone = [s for s in seats if (s.absent_since is not None and s.absent_since <= at - ABSENCE)
            or (s.connect_time is None and s.connect_deadline <= at)]
    await _end_seats(session, call, gone, LEFT, "ABSENT", at)


# What LiveKit still has to confirm, and what it reports

async def to_cut(session: AsyncSession) -> tuple[list[tuple[uuid.UUID, uuid.UUID, str]], Sequence[uuid.UUID]]:
    """Ended seats in open calls as (call, seat, account), and ended calls whose room may still exist."""
    seats = await session.execute(
        select(CallSeat.call_id, CallSeat.seat_id, CallSeat.account_id).join(Call, Call.call_id == CallSeat.call_id)
        .where(CallSeat.cut_time.is_(None), CallSeat.end_time.is_not(None), OPEN_CALL))
    calls = await session.execute(select(Call.call_id).where(Call.room_open, Call.end_time.is_not(None)))
    return [(call, seat, account) for call, seat, account in seats], calls.scalars().all()


async def seat_cut(session: AsyncSession, seat_id: uuid.UUID) -> None:
    await session.execute(update(CallSeat).where(
        CallSeat.seat_id == seat_id, CallSeat.cut_time.is_(None), CallSeat.end_time.is_not(None))
        .values(cut_time=now()).execution_options(synchronize_session=False))


async def room_closed(session: AsyncSession, call_id: uuid.UUID) -> None:
    call = await _lock(session, call_id)
    if call is None or call.status != ENDED:
        return
    call.room_open = False
    await session.execute(update(CallSeat).where(CallSeat.call_id == call_id, CallSeat.cut_time.is_(None))
                          .values(cut_time=now()).execution_options(synchronize_session=False))


async def give_up(session: AsyncSession, call_id: uuid.UUID) -> None:
    """End a call because LiveKit did not confirm that somebody is out."""
    call = await _lock(session, call_id)
    if call is not None and call.status != ENDED:
        await _end_call(session, call, "REMOVAL_UNCONFIRMED", await database_time(session))


async def open_calls(session: AsyncSession, ids: Collection[uuid.UUID] | None = None) -> set[uuid.UUID]:
    """Open calls among ``ids``, or all that have a room."""
    which = Call.room_open if ids is None else Call.call_id.in_(ids)
    return set((await session.execute(select(Call.call_id).where(OPEN_CALL, which))).scalars())


async def observed(session: AsyncSession, present: Mapping[uuid.UUID, Collection[uuid.UUID]],
                   since: dt.datetime) -> set[uuid.UUID]:
    """Note who is in which room: ``present`` holds the seats seen, by call. ``since`` is the time before LiveKit was
    asked. Returns the open seats of these calls."""
    seen = {seat for seats in present.values() for seat in seats}
    seats = {row.seat_id: row for row in await session.execute(
        select(CallSeat.seat_id, CallSeat.connect_time, CallSeat.absent_since)
        .where(CallSeat.call_id.in_(present), OPEN_SEAT))}
    here = [i for i, s in seats.items() if i in seen and (s.connect_time is None or s.absent_since is not None)]
    away = [i for i, s in seats.items() if i not in seen and s.absent_since is None
            and s.connect_time is not None and s.connect_time < since]
    if here or away:
        # In the same order as everybody else who locks several seats.
        await session.execute(select(CallSeat.seat_id).where(CallSeat.seat_id.in_([*here, *away]))
                              .order_by(CallSeat.seat_id).with_for_update())
    if here:
        await session.execute(update(CallSeat).where(CallSeat.seat_id.in_(here), OPEN_SEAT).values(
            connect_time=func.coalesce(CallSeat.connect_time, now()), absent_since=None)
            .execution_options(synchronize_session=False))
    if away:
        await session.execute(update(CallSeat).where(CallSeat.seat_id.in_(away), OPEN_SEAT).values(absent_since=since)
                              .execution_options(synchronize_session=False))
    return set(seats)


async def is_new_event(session: AsyncSession, event_id: str) -> bool:
    """Record a webhook. False if it was applied before."""
    return (await session.execute(insert(ProviderEvent).values(event_id=event_id).on_conflict_do_nothing()
                                  .returning(ProviderEvent.event_id))).first() is not None


async def forget_events(session: AsyncSession) -> None:
    await session.execute(delete(ProviderEvent).where(ProviderEvent.receive_time < now() - KEEP_EVENTS)
                          .execution_options(synchronize_session=False))
