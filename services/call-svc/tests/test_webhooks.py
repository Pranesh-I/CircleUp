"""CU-104, CU-109: only LiveKit's own webhooks count, and each one once."""
from __future__ import annotations

import asyncio

import pytest
from fakes import signed, signed_webhook

from circleup.call.v1 import call_pb2 as c


async def deliver(world, body: bytes, authorization: str) -> None:
    await world.ask(None, "HandleProviderEvent", c.HandleProviderEventRequest(body=body, authorization=authorization))
    await world.upkeep.settle()


async def scene(world):
    group_id, [ann, ben, _] = world.group_of()
    call = await world.start(ann, group_id)
    await world.enter(ann, call)
    await world.enter(ben, call)
    return call, ann, ben


async def test_a_webhook_makes_call_look_at_the_room(world):
    call, *_ = await scene(world)
    assert all(seat.connect_time is None for seat in await world.seats(call))
    await deliver(world, *signed_webhook(call.call_id))
    assert all(seat.connect_time for seat in await world.seats(call))


async def test_a_repeated_webhook_is_applied_once(world):
    call, *_ = await scene(world)
    webhook = signed_webhook(call.call_id)
    await deliver(world, *webhook)
    looked = world.livekit.asked["participants"]
    for _ in range(3):
        await deliver(world, *webhook)
    await asyncio.gather(*(deliver(world, *webhook) for _ in range(10)))
    assert world.livekit.asked["participants"] == looked == 1


async def test_ten_copies_at_once_are_applied_once(world):
    call, *_ = await scene(world)
    webhook = signed_webhook(call.call_id)
    await asyncio.gather(*(deliver(world, *webhook) for _ in range(10)))
    assert world.livekit.asked["participants"] == 1


async def test_a_late_webhook_brings_nothing_back(world):
    """"joined" arrives after the person has left and after the call has ended."""
    call, ann, ben = await scene(world)
    late = [signed_webhook(call.call_id, "participant_joined") for _ in range(2)]
    await world.leave(ben, call)
    await world.sweep()
    await deliver(world, *late[0])
    assert (await world.states(ann, call))[ben] == "LEFT" and world.livekit.people(call.call_id) == {ann}
    await world.end(ann, call)
    await world.sweep()
    await deliver(world, *late[1])
    assert (await world.row(call)).status == "ENDED" and not world.livekit.open


@pytest.mark.parametrize("fault", ["changed body", "one more space", "other key", "other secret", "expired",
                                   "a participant's token", "nothing", "not JSON", "no event ID"])
async def test_everything_else_is_refused(world, fails, fault):
    call, ann, _ = await scene(world)
    body, authorization = signed_webhook(call.call_id)
    if fault == "changed body":
        body = body.replace(b"joined", b"left!!")
    elif fault == "one more space":
        body += b" "
    elif fault == "other key":
        body, authorization = signed_webhook(call.call_id, key="other")
    elif fault == "other secret":
        body, authorization = signed_webhook(call.call_id, secret="x" * 40)
    elif fault == "expired":
        body, authorization = signed_webhook(call.call_id, valid_for=-120)
    elif fault == "a participant's token":
        # Signed with the same secret, so only the missing hash tells the two apart.
        authorization = (await world.admit(ann, call)).access_token
    elif fault == "nothing":
        authorization = ""
    elif fault == "not JSON":
        body = b"\xff\xfe"
    else:
        body, authorization = signed({"event": "room_started", "room": {"name": f"call-{call.call_id}"}})
    with fails("UNAUTHENTICATED"):
        await deliver(world, body, authorization)
    assert not world.livekit.asked["participants"]


async def test_a_webhook_about_another_room_changes_nothing(world):
    call, *_ = await scene(world)
    await deliver(world, *signed_webhook("not-a-call"))
    assert not world.livekit.asked["participants"] and len(world.livekit.open) == 1


async def test_only_the_gateway_delivers_webhooks(world, caller, fails):
    async with caller("event-svc") as stub:
        with fails("PERMISSION_DENIED", "PEER_NOT_AUTHORIZED"):
            await stub.HandleProviderEvent(c.HandleProviderEventRequest())
