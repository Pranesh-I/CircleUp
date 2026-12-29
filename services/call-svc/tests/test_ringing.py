"""CU-103: ringing is stored with the call, repeated until accepted and dropped when it ends. Calls of events."""
from __future__ import annotations

import datetime as dt
import time
import uuid

import grpc
import pytest
from sqlalchemy import update

from call_svc.models import jobs
from circleup.call.v1 import call_pb2 as c
from circleup_grpc.context import actor_var, idempotency_key_var

PAST = dt.datetime(2026, 1, 1, tzinfo=dt.UTC)


async def retry_now(world):
    """As if the waiting time after a failure were over."""
    async with world.sessions.begin() as session:
        await session.execute(update(jobs.table).where(jobs.table.c.finish_time.is_(None)).values(next_attempt_time=PAST))
    await world.work()


async def ring_over(world, call):
    now = dt.datetime.now(dt.UTC)
    await world.change(call, start_time=now - dt.timedelta(seconds=50), ring_until=now - dt.timedelta(seconds=1),
                       end_deadline=now + dt.timedelta(minutes=30))


async def test_the_others_are_rung_once_with_ids_only(world):
    group_id, [ann, ben, cem] = world.group_of()
    call = await world.start(ann, group_id)
    await world.start(ben, group_id)
    await world.work()
    [request] = world.notification.accepted.values()
    assert world.notification.about(call.call_id) == [("INCOMING_CALL", {ben, cem})]
    assert dict(request.data) == {"group_id": group_id, "call_id": call.call_id, "call_kind": "VIDEO", "caller_id": ann}
    assert request.group_id == group_id
    assert request.expire_time.ToDatetime(dt.UTC) == (await world.row(call)).ring_until


async def test_ringing_is_repeated_with_the_same_id_until_accepted(world):
    group_id, [ann, ben, cem] = world.group_of()
    world.notification.down = True
    call = await world.start(ann, group_id)
    await world.work()
    await retry_now(world)
    assert world.notification.asked == 2 and not world.notification.accepted
    await world.decline(cem, call)
    world.notification.down = False
    await retry_now(world)
    await retry_now(world)
    assert world.notification.about(call.call_id) == [("INCOMING_CALL", {ben})], "who declined is not rung any more"
    assert world.notification.asked == 3


@pytest.mark.parametrize("how", ["ended", "rung long enough"])
async def test_ringing_is_dropped_when_it_ends(world, how):
    group_id, [ann, *_] = world.group_of()
    world.notification.down = True
    call = await world.start(ann, group_id)
    await world.work()
    if how == "ended":
        await world.end(ann, call)
    else:
        await ring_over(world, call)
    world.notification.down = False
    await retry_now(world)
    assert "INCOMING_CALL" not in [kind for kind, _ in world.notification.about(call.call_id)]
    assert all(job.finish_time for job in await world.jobs(call))


async def test_apps_that_still_ring_are_told_that_the_call_is_over(world):
    group_id, [ann, ben, cem] = world.group_of()
    call = await world.start(ann, group_id)
    await world.work()
    await world.decline(ben, call)
    await world.end(ann, call)
    await world.work()
    assert world.notification.about(call.call_id) == [("INCOMING_CALL", {ben, cem}), ("CALL_ENDED", {cem})]


async def test_a_call_that_nobody_answers_ends(world):
    group_id, [ann, *_] = world.group_of()
    call = await world.start(ann, group_id)
    await world.enter(ann, call)
    await world.sweep()
    assert (await world.row(call)).status == "RINGING"
    await ring_over(world, call)
    await world.sweep()
    row = await world.row(call)
    assert (row.status, row.end_reason, row.room_open) == ("ENDED", "NO_ANSWER", False)
    assert not world.livekit.open


async def test_a_call_that_everybody_declines_ends(world):
    group_id, [ann, ben, cem] = world.group_of()
    call = await world.start(ann, group_id)
    await world.enter(ann, call)
    await world.decline(ben, call)
    assert (await world.row(call)).status == "RINGING"
    await world.decline(cem, call)
    await world.decline(cem, call)
    assert (await world.row(call)).end_reason == "NO_ANSWER"


async def event_call(stub, group_id, account_id, event_id, trigger_id="t1", kind=c.CALL_KIND_AUDIO) -> c.Call:
    return (await stub.StartEventCall(c.StartEventCallRequest(
        group_id=group_id, event_id=event_id, account_id=account_id, kind=kind, trigger_id=trigger_id))).call


async def test_an_event_rings_everybody_and_turns_nothing_on(world, caller):
    group_id, [ann, ben, cem] = world.group_of()
    event_id = str(uuid.uuid4())
    async with caller("event-svc") as stub:
        call = await event_call(stub, group_id, ann, event_id)
        assert call.event_id == event_id and not await world.seats(call)
        await world.work()
        assert world.notification.about(call.call_id) == [("INCOMING_CALL", {ann, ben, cem})]
        assert await event_call(stub, group_id, ann, event_id) == call
    reply = await world.admit(ben, call)
    assert reply.join_with_media_off and reply.call.status == c.CALL_STATUS_ACTIVE
    [me] = [p for p in reply.call.participants if p.account_id == ben]
    assert me.audio_muted and me.video_muted


async def test_a_repeated_trigger_returns_its_call_even_after_the_end(world, caller):
    group_id, [ann, *_] = world.group_of()
    async with caller("event-svc") as stub:
        call = await event_call(stub, group_id, ann, "e1")
        await world.end(ann, call)
        again = await event_call(stub, group_id, ann, "e1")
        assert (again.call_id, again.status) == (call.call_id, c.CALL_STATUS_ENDED)
        assert (await event_call(stub, group_id, ann, "e1", "t2")).call_id != call.call_id


async def test_the_request_as_event_sends_it_is_answered_in_time(world, caller):
    """event_svc/outbound.py: no acting user, the trigger also as idempotency key, 3 seconds per try, repeated."""
    group_id, [ann, *_] = world.group_of(8)
    trigger = str(uuid.uuid4())
    request = c.StartEventCallRequest(group_id=group_id, event_id=str(uuid.uuid4()), account_id=ann,
                                      kind=c.CALL_KIND_VIDEO, trigger_id=trigger)
    actor_var.set(None)
    idempotency_key_var.set(trigger)
    async with caller("event-svc") as stub:
        world.group.delay = 10.0
        with pytest.raises(grpc.aio.AioRpcError) as failed:  # Event repeats both
            await stub.StartEventCall(request, timeout=3.0)
        assert failed.value.code().name in ("DEADLINE_EXCEEDED", "UNAVAILABLE")
        world.group.delay = 0.0
        began = time.monotonic()
        call_ids = {(await stub.StartEventCall(request, timeout=3.0)).call.call_id for _ in range(5)}
        assert time.monotonic() - began < 3.0
    assert len(call_ids) == 1 and "" not in call_ids


async def test_an_event_during_a_call_rings_those_who_are_not_in_it(world, caller):
    group_id, [ann, ben, cem] = world.group_of()
    call = await world.start(ann, group_id)
    await world.work()
    await world.enter(ann, call)
    await world.enter(ben, call)
    await world.decline(cem, call)
    async with caller("event-svc") as stub:
        assert (await event_call(stub, group_id, ann, "e1")).call_id == call.call_id
        assert (await event_call(stub, group_id, ann, "e1")).call_id == call.call_id
    await world.work()
    assert world.notification.about(call.call_id) == [("INCOMING_CALL", {ben, cem}), ("INCOMING_CALL", {cem})]
    assert await world.states(ann, call) == {ann: "JOINED", ben: "JOINED", cem: "RINGING"}


async def test_an_events_call_waits_for_late_people_while_it_rings(world, caller):
    group_id, [ann, ben, _] = world.group_of()
    async with caller("event-svc") as stub:
        call = await event_call(stub, group_id, ann, "e1")
    await world.enter(ann, call)
    await world.leave(ann, call)
    await world.sweep()
    assert (await world.row(call)).status == "ACTIVE"
    await world.enter(ben, call)
    await ring_over(world, call)
    await world.sweep()
    assert (await world.row(call)).status == "ACTIVE"
    await world.leave(ben, call)
    assert (await world.row(call)).end_reason == "EMPTY"


async def test_only_event_starts_event_calls_and_group_still_decides(world, caller, fails):
    group_id, [ann, *_] = world.group_of()
    async with caller("api-gateway") as stub:
        with fails("PERMISSION_DENIED", "PEER_NOT_AUTHORIZED"):
            await event_call(stub, group_id, ann, "e1")
    async with caller("event-svc") as stub:
        with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
            await event_call(stub, group_id, str(uuid.uuid4()), "e1")
        for missing in ({"event_id": ""}, {"trigger_id": ""}, {"account_id": ""}, {"trigger_id": "x" * 201}):
            values = {"event_id": "e1", "trigger_id": "t1", "account_id": ann} | missing
            with fails("INVALID_ARGUMENT"):
                await event_call(stub, group_id, **values)
