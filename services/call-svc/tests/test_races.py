"""CU-108: simultaneous requests on real PostgreSQL, and people who may not be in a call."""
from __future__ import annotations

import asyncio
import time
import uuid

import grpc
import pytest
from fakes import Refused

from circleup.call.v1 import call_pb2 as c
from circleup_grpc import error_reason


async def attempt(work) -> str:
    try:
        await work
    except grpc.aio.AioRpcError as error:
        return error_reason(error) or error.code().name
    except Refused:  # admitted, but removed before the connection
        return "REFUSED"
    return "OK"


@pytest.mark.parametrize("seats", [8, 3, 1])
async def test_twenty_people_and_too_few_seats(world, seats):
    group_id, people = world.group_of(20, seats=seats)
    call = await world.start(people[0], group_id)
    times = []

    async def timed(person) -> str:
        started = time.monotonic()
        result = await attempt(world.enter(person, call))
        times.append(time.monotonic() - started)
        return result

    results = await asyncio.gather(*map(timed, people))
    print(f"MEASURED slowest of 20 simultaneous joins for {seats} seats: {max(times):.2f} s")
    slow = [result for result in results if result not in ("OK", "CALL_FULL")]
    assert not slow, f"{len(slow)} of 20 requests got no answer, the slowest after {max(times):.2f} s: {slow}"
    assert sorted(results) == ["CALL_FULL"] * (20 - seats) + ["OK"] * seats
    assert len(world.livekit.people(call.call_id)) == world.livekit.most == seats
    assert sorted(seat.number for seat in await world.seats(call)) == list(range(1, seats + 1))


async def test_the_last_seat_goes_to_one_person(world):
    group_id, people = world.group_of(9, seats=4)
    call = await world.start(people[0], group_id)
    for person in people[:3]:
        await world.enter(person, call)
    results = await asyncio.gather(*(attempt(world.enter(person, call)) for person in people[3:]))
    assert results.count("OK") == 1 and results.count("CALL_FULL") == 5


async def test_one_person_on_many_devices_takes_one_seat(world):
    group_id, [ann, *_] = world.group_of()
    call = await world.start(ann, group_id)
    assert await asyncio.gather(*(attempt(world.enter(ann, call)) for _ in range(10))) == ["OK"] * 10
    assert len(await world.seats(call)) == 1


async def test_seats_are_never_exceeded_while_people_come_and_go(running):
    group_id, people = running.group_of(14, seats=5)
    call = await running.start(people[0], group_id)
    await running.enter(people[0], call)

    async def restless(person):
        for _ in range(6):
            if await attempt(running.enter(person, call)) == "OK":
                assert len(running.livekit.people(call.call_id)) <= 5
                await running.leave(person, call)
            await asyncio.sleep(0.01)

    await asyncio.gather(*map(restless, people[1:]))
    assert running.livekit.most <= 5


async def test_ten_people_start_one_call(world):
    group_id, people = world.group_of(10)
    calls = await asyncio.gather(*(world.start(person, group_id) for person in people))
    assert len({call.call_id for call in calls}) == 1
    assert len(await world.jobs(calls[0])) == 1, "it rings once"


async def test_ten_copies_of_a_trigger_start_one_call(world, caller):
    group_id, [ann, *_] = world.group_of()
    async with caller("event-svc") as stub:
        replies = await asyncio.gather(*(stub.StartEventCall(c.StartEventCallRequest(
            group_id=group_id, event_id="e1", account_id=ann, kind=c.CALL_KIND_AUDIO, trigger_id="t1")) for _ in range(10)))
    assert len({reply.call.call_id for reply in replies}) == 1
    assert len(await world.jobs(replies[0].call)) == 1


async def test_joining_while_the_call_ends_leaves_nobody_behind(running):
    for _ in range(5):
        group_id, people = running.group_of(8)
        call = await running.start(people[0], group_id)
        await running.enter(people[0], call)
        await asyncio.gather(running.end(people[0], call), *(attempt(running.admit(p, call)) for p in people[1:]))
        await running.until(lambda name=f"call-{call.call_id}": name not in running.livekit.open)
        assert not [seat for seat in await running.seats(call) if seat.end_time is None]


async def test_joining_while_being_removed_leaves_nobody_behind(running, caller):
    group_id, people = running.group_of(6)
    call = await running.start(people[0], group_id)
    await running.enter(people[0], call)
    circle = running.group.groups[group_id]

    async def remove(person):
        circle.members.remove(person)
        async with caller("group-svc") as stub:
            await stub.RevokeParticipants(c.RevokeParticipantsRequest(group_id=group_id, account_id=person))

    await asyncio.gather(*(attempt(running.enter(p, call)) for p in people[1:]), *(remove(p) for p in people[1:]))
    await running.until(lambda: running.livekit.people(call.call_id) == {people[0]}, 5)


async def test_strangers_and_foreign_calls(world, fails):
    group_id, [ann, *_] = world.group_of()
    call, stranger = await world.start(ann, group_id), str(uuid.uuid4())
    own_group, _ = world.group_of()
    world.group.groups[own_group].members.append(stranger)
    for method in (world.admit, world.view, world.end):
        with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
            await method(stranger, call)
    # Naming the own group does not open a call of another one.
    foreign = c.Call(group_id=own_group, call_id=call.call_id)
    for method in (world.admit, world.view, world.leave, world.decline):
        with fails("NOT_FOUND"):
            await method(stranger, foreign)
    assert not await world.seats(call) and not world.livekit.open


async def test_a_token_opens_no_other_room(world):
    (one, [ann, *_]), (two, [ben, *_]) = world.group_of(), world.group_of()
    first, second = await world.start(ann, one), await world.start(ben, two)
    await world.enter(ben, second)
    token = await world.enter(ann, first)
    assert world.livekit.people(second.call_id) == {ben}
    await world.end(ann, first)
    await world.sweep()
    with pytest.raises(Refused):
        world.livekit.connect(token)


async def test_somebody_with_a_token_of_our_livekit_but_without_a_seat_is_thrown_out(running):
    group_id, [ann, *_] = running.group_of()
    call = await running.start(ann, group_id)
    await running.enter(ann, call)
    for name in (f"{uuid.uuid4()}_{uuid.uuid4()}", "nobody"):
        running.livekit.connect(running.livekit.token(f"call-{call.call_id}", name, video=True).value)
    await running.until(lambda: running.livekit.people(call.call_id) == {ann}, 2)
