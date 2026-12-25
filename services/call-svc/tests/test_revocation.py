"""CU-105, CU-109: access ends within five seconds of the commit, whatever else fails.

"The commit" is the moment the fake Group's state changes. Access has ended when the person is out of LiveKit's
room. No test calls RevokeParticipants or publishes RulesChanged unless it says so, so they also cover a stopped
RabbitMQ and a blocked RevokeParticipants.
"""
from __future__ import annotations

import asyncio
import datetime as dt
import logging
import time
import uuid

import pytest
from fakes import Refused
from sqlalchemy import func, insert, select, update

from call_svc.app import event_handlers
from call_svc.models import Call, CallSeat
from circleup.call.v1 import call_pb2 as c
from circleup.group.v1 import group_pb2 as g

LIMIT = 5.0
#: Of these, for cutting the access once a lease has ended or a revocation has arrived.
CUT = 1.5


async def talking(world, size=4, seated=3, **rules):
    group_id, people = world.group_of(size, **rules)
    call = await world.start(people[0], group_id)
    tokens = {person: await world.enter(person, call) for person in people[:seated]}
    return call, people, tokens


async def out(world, call, *accounts) -> float:
    """When the last of ``accounts`` was out of LiveKit's room."""
    await world.until(lambda: not world.livekit.people(call.call_id) & set(accounts), LIMIT + 3)
    return time.monotonic()


async def test_a_call_goes_on_while_group_agrees(running):
    call, people, _ = await talking(running)
    await asyncio.sleep(4)
    assert running.livekit.people(call.call_id) == set(people[:3])


async def test_a_removed_member_is_out_and_stays_out(running, fails):
    call, [ann, ben, cem, _], tokens = await talking(running)
    circle = running.group.groups[call.group_id]
    circle.members.remove(ben)
    committed = time.monotonic()
    assert await out(running, call, ben) - committed < LIMIT
    with pytest.raises(Refused):
        running.livekit.connect(tokens[ben])
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await running.admit(ben, call)
    assert running.livekit.people(call.call_id) == {ann, cem}
    assert (await running.states(ann, call))[ben] == "REMOVED"
    # Back in the group: a new seat, and the old token stays worthless.
    circle.members.append(ben)
    await running.enter(ben, call)
    with pytest.raises(Refused):
        running.livekit.connect(tokens[ben])


async def test_an_old_token_does_not_help_even_if_livekit_forgets_revocations(running):
    """Second line of defence: whoever has no open seat is thrown out again."""
    running.livekit.revokes = False
    call, [_, ben, *_], tokens = await talking(running)
    running.group.groups[call.group_id].members.remove(ben)
    await out(running, call, ben)
    for _ in range(2):
        running.livekit.connect(tokens[ben])
        assert await out(running, call, ben) - time.monotonic() < 2


@pytest.mark.parametrize("change", ["feature", "suspended group", "too few members", "suspended account", "age"])
async def test_rules_and_states_count_too(running, change):
    call, people, _ = await talking(running)
    circle = running.group.groups[call.group_id]
    affected = people[:3]
    if change == "feature":
        circle.calls_enabled = False
    elif change == "suspended group":
        circle.status = g.GROUP_STATUS_SUSPENDED
    elif change == "too few members":
        circle.status = g.GROUP_STATUS_RESTRICTED
    else:
        affected = [people[1]]
        (circle.inactive if change == "suspended account" else circle.wrong_age).add(people[1])
    committed = time.monotonic()
    assert await out(running, call, *affected) - committed < LIMIT
    assert (await running.row(call)).status == ("ENDED" if len(affected) == 3 else "ACTIVE")


async def test_everything_ends_when_group_is_down(running):
    call, people, _ = await talking(running)
    running.group.down = True
    committed = time.monotonic()
    ended = await out(running, call, *people)
    assert 1.5 < ended - committed < LIMIT, "one failed check would have been survived"
    running.group.down = False
    await asyncio.sleep(1.2)
    assert (await running.row(call)).status == "ENDED"


async def test_one_failed_check_ends_nothing(running):
    call, people, _ = await talking(running)
    running.group.down = True
    await asyncio.sleep(1.1)
    running.group.down = False
    await asyncio.sleep(2.5)
    assert running.livekit.people(call.call_id) == set(people[:3])


@pytest.mark.parametrize("delay", [0.7, 1.5])
async def test_a_slow_network_gives_no_extra_time(running, delay):
    """At 0.7 s the last good answer describes the state just before the commit. At 1.5 s none arrives in time."""
    call, [_, ben, *_], _ = await talking(running)
    if delay < 1:
        running.group.delay = delay
        await asyncio.sleep(2)
        assert ben in running.livekit.people(call.call_id)
    running.group.delay = delay
    running.group.groups[call.group_id].members.remove(ben)
    committed = time.monotonic()
    assert await out(running, call, ben) - committed < LIMIT


async def test_a_lease_never_lasts_longer_than_three_seconds_after_the_question(world):
    call, [_, ben, *_], _ = await talking(world)
    before = dt.datetime.now(dt.UTC)
    world.group.delay = 0.5
    await asyncio.sleep(0.4)
    asked = dt.datetime.now(dt.UTC)
    await world.upkeep.renew_leases()
    answered = dt.datetime.now(dt.UTC)
    for seat in await world.seats(call):
        assert before < seat.lease_until - dt.timedelta(seconds=3) < asked + dt.timedelta(seconds=0.3) < answered


async def test_a_smaller_call_limit_removes_the_latest_people(running):
    call, [ann, ben, cem, dan], _ = await talking(running, seated=4)
    # Cem and Dan joined at the same moment.
    same = (await running.seats(call))[2].reserve_time
    await running.change_seat(call, dan, reserve_time=same)
    circle = running.group.groups[call.group_id]
    circle.seats, circle.revision = 3, 2
    committed = time.monotonic()
    higher, lower = max(cem, dan), min(cem, dan)
    assert await out(running, call, higher) - committed < LIMIT
    await asyncio.sleep(1.2)
    assert running.livekit.people(call.call_id) == {ann, ben, lower}
    assert (await running.view(ann, call)).maximum_participants == 3


async def test_a_shorter_duration_counts_from_the_start(running):
    call, people, _ = await talking(running)
    now = dt.datetime.now(dt.UTC)
    await running.change(call, start_time=now - dt.timedelta(minutes=20), end_deadline=now + dt.timedelta(minutes=40))
    circle = running.group.groups[call.group_id]
    circle.seconds, circle.revision = 1800, 2
    await running.until(lambda: _deadline_in(running, call, 600))
    assert running.livekit.people(call.call_id) == set(people[:3])
    circle.seconds, circle.revision = 600, 3
    committed = time.monotonic()
    assert await out(running, call, *people) - committed < LIMIT
    assert (await running.row(call)).end_reason == "DEADLINE"


async def _deadline_in(world, call, seconds) -> bool:
    left = (await world.row(call)).end_deadline - dt.datetime.now(dt.UTC)
    return left < dt.timedelta(seconds=seconds)


async def test_an_older_answer_does_not_bring_back_an_older_limit(world):
    from call_svc import store
    from call_svc.permissions import Limits

    call, *_ = await talking(world)
    for limits in (Limits(3, 600, 5), Limits(8, 3600, 4)):
        async with store.transaction(world.sessions) as session:
            await store.limit(session, uuid.UUID(call.call_id), limits)
    assert (await world.row(call)).maximum_participants == 3


async def test_revoke_participants_cuts_at_once_and_can_be_repeated(running, caller):
    call, [ann, ben, *_], tokens = await talking(running)
    running.group.groups[call.group_id].members.remove(ben)
    request = c.RevokeParticipantsRequest(group_id=call.group_id, account_id=ben, reason="removed")
    async with caller("group-svc") as stub:
        sent = time.monotonic()
        assert (await stub.RevokeParticipants(request)).revoked_count == 1
        took = await out(running, call, ben) - sent
        assert (await stub.RevokeParticipants(request)).revoked_count == 0
    print(f"MEASURED from RevokeParticipants to out: {took:.2f} s")
    assert took < CUT
    assert "REVOKED" in {seat.end_reason for seat in await running.seats(call)}
    with pytest.raises(Refused):
        running.livekit.connect(tokens[ben])
    assert ann in running.livekit.people(call.call_id)


async def test_revoke_participants_for_an_account_or_a_group(world, caller, fails):
    one, [ann, ben, *_], _ = await talking(world)
    group_id, [eve, *_] = world.group_of()
    world.group.groups[group_id].members += [ann, ben]
    two = await world.start(eve, group_id)
    for person in (eve, ann, ben):
        await world.enter(person, two)
    async with caller("identity-svc") as stub:
        assert (await stub.RevokeParticipants(c.RevokeParticipantsRequest(account_id=ann))).revoked_count == 2
        with fails("INVALID_ARGUMENT"):
            await stub.RevokeParticipants(c.RevokeParticipantsRequest())
    async with caller("group-svc") as stub:
        assert (await stub.RevokeParticipants(c.RevokeParticipantsRequest(group_id=one.group_id))).revoked_count == 2
    await world.sweep()
    assert not world.livekit.people(one.call_id) and world.livekit.people(two.call_id) == {eve, ben}
    assert (await world.row(one)).end_reason == "REVOKED" and (await world.row(two)).status == "ACTIVE"
    async with caller("event-svc") as stub:
        with fails("PERMISSION_DENIED", "PEER_NOT_AUTHORIZED"):
            await stub.RevokeParticipants(c.RevokeParticipantsRequest(account_id=ben))


async def test_a_ringing_person_who_is_revoked_is_no_longer_rung(world, caller):
    group_id, [ann, ben, cem] = world.group_of()
    call = await world.start(ann, group_id)
    async with caller("group-svc") as stub:
        await stub.RevokeParticipants(c.RevokeParticipantsRequest(group_id=group_id, account_id=ben))
    await world.work()
    assert world.notification.about(call.call_id) == [("INCOMING_CALL", {cem})]
    assert (await world.row(call)).status == "RINGING"


async def test_changed_rules_are_checked_at_once(world, monkeypatch):
    monkeypatch.setattr("call_svc.upkeep.RENEW_SECONDS", 60)  # only the event can cause a check
    async with world.upkeep.running():
        call, people, _ = await talking(world)
        await asyncio.sleep(0.5)  # a lease that was just confirmed is not checked again
        world.group.groups[call.group_id].calls_enabled = False
        arrived = time.monotonic()
        await event_handlers(world.upkeep)["rules_changed"].apply(None, None)
        took = await out(world, call, *people) - arrived
    print(f"MEASURED from RulesChanged to out: {took:.2f} s")
    assert took < CUT
    assert {seat.end_reason for seat in await world.seats(call)} == {"REFUSED"}, "not because a lease ran out"


async def test_an_unconfirmed_removal_closes_the_room_and_raises_an_alert(running, caplog):
    call, [_, ben, *others], tokens = await talking(running)
    running.livekit.removals_fail = True
    running.group.groups[call.group_id].members.remove(ben)
    committed = time.monotonic()
    with caplog.at_level(logging.ERROR, "call_svc.upkeep"):
        assert await out(running, call, ben, *others) - committed < LIMIT
        await running.until(lambda: _is_closed(running, call))
    assert running.livekit.asked["remove"] >= 2, "it was tried again first"
    assert "ALERT" in caplog.text and call.call_id in caplog.text
    row = await running.row(call)
    assert (row.status, row.end_reason) == ("ENDED", "REMOVAL_UNCONFIRMED")
    with pytest.raises(Refused):
        running.livekit.connect(tokens[ben])


async def _is_closed(world, call) -> bool:
    return not (await world.row(call)).room_open


async def test_closing_is_repeated_until_livekit_confirms_it(running, caplog):
    call, people, _ = await talking(running)
    running.livekit.down = True
    with caplog.at_level(logging.ERROR, "call_svc.upkeep"):
        await running.end(people[0], call)
        await asyncio.sleep(2.5)
    assert running.livekit.asked["close"] >= 2 and caplog.text.count("ALERT") == 1
    assert (await running.row(call)).room_open, "nothing is confirmed yet"
    assert all(seat.cut_time is None for seat in await running.seats(call))
    running.livekit.down = False
    await running.until(lambda: _is_closed(running, call))
    assert not running.livekit.open


async def test_what_was_open_before_a_restart_is_finished_after_it(world):
    """Nothing is kept only in memory: a new process cuts what the old one had not."""
    call, [ann, ben, *_], _ = await talking(world)
    world.livekit.down = True
    await world.leave(ben, call)
    await world.sweep()
    world.livekit.down = False
    from call_svc.upkeep import Upkeep

    fresh = Upkeep(world.sessions, world.livekit, world.dependencies.permissions)
    for _ in range(2):
        await fresh.sweep()
        await fresh.settle()
    assert ben not in world.livekit.people(call.call_id)


async def many_calls(world, calls: int) -> None:
    """Full calls with an open room, whose leases were confirmed 0.4 seconds ago."""
    async with world.sessions.begin() as session:
        now = await session.scalar(select(func.clock_timestamp()))
        soon = now + dt.timedelta(minutes=5)
        for _ in range(calls):
            group_id, people = world.group_of(8)
            call_id = uuid.uuid4()
            await session.execute(insert(Call).values(
                call_id=call_id, group_id=uuid.UUID(group_id), initiator_account_id=people[0], kind="AUDIO", status="ACTIVE",
                maximum_participants=8, rules_revision=1, start_time=now, ring_until=now,
                end_deadline=now + dt.timedelta(hours=1), room_open=True))
            seats = [{"seat_id": uuid.uuid4(), "call_id": call_id, "account_id": person, "number": n, "reserve_time": now,
                      "connect_deadline": soon, "lease_until": soon} for n, person in enumerate(people, 1)]
            await session.execute(insert(CallSeat), seats)
            world.livekit.open[f"call-{call_id}"] = {f"{s['account_id']}_{s['seat_id']}" for s in seats}
    async with world.sessions.begin() as session:
        await session.execute(update(CallSeat).values(lease_until=func.clock_timestamp() + dt.timedelta(seconds=2.6)))
    world.group.batches.clear()


async def test_leases_of_more_seats_than_one_question_may_hold_are_renewed_in_time(world, caplog):
    """1,008 seats in 126 calls."""
    await many_calls(world, 126)
    started = time.monotonic()
    await world.upkeep.renew_leases()
    took = time.monotonic() - started
    print(f"MEASURED renewing 1,008 leases: {took:.2f} s, "
          f"{sum('limits of a group' in r.getMessage() for r in caplog.records)} of 126 limits not confirmed")
    assert sorted(world.group.batches) == [8, 500, 500]
    async with world.sessions() as session:
        left = (await session.execute(select(CallSeat.lease_until - func.clock_timestamp()))).scalars().all()
    # Without the renewal, at most 2.6 - took would be left.
    assert len(left) == 1008 and min(left).total_seconds() > 2.6 - took + 0.2
    assert took < 2


async def test_when_many_calls_lose_their_leases_all_rooms_are_closed_within_the_time_for_cutting(world):
    """The approved budget leaves 1.5 seconds between the end of a lease and the end of access."""
    await many_calls(world, 126)
    world.group.down = True
    async with world.upkeep.running():  # with the service's own timers
        async with world.sessions.begin() as session:
            await session.execute(update(CallSeat).values(lease_until=func.clock_timestamp() + dt.timedelta(seconds=0.5)))
        ended = time.monotonic() + 0.5
        await world.until(lambda: not world.livekit.open, 15)
        took = time.monotonic() - ended
    print(f"MEASURED from the end of 126 calls' leases to the last closed room: {took:.2f} s")
    assert took < CUT


async def test_one_blocked_call_does_not_hold_up_the_others(world):
    blocked, *_ = await talking(world)
    free, *_ = await talking(world)
    async with world.sessions.begin() as session:
        await session.execute(update(CallSeat).values(lease_until=func.clock_timestamp()))
    async with world.sessions.begin() as session:
        await session.execute(select(Call).where(Call.call_id == uuid.UUID(blocked.call_id)).with_for_update())
        work = asyncio.create_task(world.upkeep.sweep())
        await world.until(lambda: _ended(world, free), 2)
        assert (await world.row(blocked)).status == "ACTIVE"
    await work
    await world.upkeep.sweep()  # a quarter of a second later in the service
    assert await _ended(world, blocked)


async def _ended(world, call) -> bool:
    return (await world.row(call)).status == "ENDED"
