"""CU-105, CU-109: leaving, ending, muting, time limits and people who disappear."""
from __future__ import annotations

import datetime as dt
import uuid

import pytest
from fakes import Refused
from sqlalchemy import select

from call_svc.models import messaging
from circleup.call.v1 import call_pb2 as c
from circleup.common.v1 import audit_pb2, events_pb2


async def talking(world, size=3, seated=2, **rules):
    """A call in which the first ``seated`` people talk. The second one started it, the first owns the group."""
    group_id, people = world.group_of(size, **rules)
    call = await world.start(people[1], group_id)
    tokens = [await world.enter(person, call) for person in people[:seated]]
    return call, people, tokens


async def audits(world, call) -> list[events_pb2.AuditRecorded]:
    async with world.sessions() as session:
        bodies = (await session.execute(select(messaging.outbox.c.body))).scalars().all()
    events = [events_pb2.DomainEvent.FromString(body).audit_recorded for body in bodies]
    return [event for event in events if event.target_id == call.call_id]


async def test_leaving_works_without_group_and_can_be_repeated(world):
    call, [ann, ben, _], tokens = await talking(world)
    world.group.down = True
    for _ in range(2):
        await world.leave(ann, call)
        await world.sweep()
    assert world.livekit.people(call.call_id) == {ben}
    with pytest.raises(Refused):
        world.livekit.connect(tokens[0])
    world.group.down = False
    assert (await world.states(ben, call))[ann] == "LEFT"
    # Coming back is a new admission.
    assert await world.enter(ann, call) != tokens[0]
    assert len(await world.seats(call)) == 3


async def test_leaving_works_while_livekit_is_down(world):
    call, [ann, ben, _], _ = await talking(world)
    world.livekit.down = True
    await world.leave(ann, call)
    assert (await world.states(ben, call))[ann] == "LEFT"


async def test_the_last_person_ends_the_call(world):
    call, [ann, ben, _], _ = await talking(world)
    await world.leave(ann, call)
    await world.leave(ben, call)
    await world.sweep()
    row = await world.row(call)
    assert (row.status, row.end_reason, row.room_open) == ("ENDED", "EMPTY", False)
    assert not world.livekit.open and all(seat.cut_time for seat in await world.seats(call))


async def test_hanging_up_before_the_own_connection_ends_the_call(world):
    group_id, [ann, *_] = world.group_of()
    call = await world.start(ann, group_id)
    await world.leave(ann, call)
    assert (await world.row(call)).status == "ENDED"


async def test_a_stranger_cannot_leave_or_decline(world, fails):
    call, *_ = await talking(world)
    for method in (world.leave, world.decline):
        with fails("NOT_FOUND"):
            await method(str(uuid.uuid4()), call)


async def test_the_person_who_started_it_ends_it_without_audit(world):
    call, [ann, ben, _], tokens = await talking(world)
    ended = await world.end(ben, call)
    assert ended.status == c.CALL_STATUS_ENDED and ended.HasField("end_time")
    assert {p.account_id: p.status for p in ended.participants if p.join_time.seconds} == {
        ann: c.PARTICIPANT_STATUS_LEFT, ben: c.PARTICIPANT_STATUS_LEFT}
    await world.sweep()
    assert not world.livekit.open and not await audits(world, call)
    with pytest.raises(Refused):
        world.livekit.connect(tokens[0])


async def test_an_owner_who_ends_somebody_elses_call_is_audited_once(world):
    call, [ann, *_], _ = await talking(world)
    for _ in range(2):
        await world.end(ann, call)
    [audit] = await audits(world, call)
    assert audit == events_pb2.AuditRecorded(operation=audit_pb2.AUDIT_OPERATION_CALL_ENDED_BY_OWNER,
                                             actor_account_id=ann, target_id=call.call_id, group_id=call.group_id)


async def test_without_the_audit_the_owner_does_not_end_the_call(world, monkeypatch, fails):
    call, [ann, *_], _ = await talking(world)

    async def broken(session, payload):
        raise OSError("disk full")

    monkeypatch.setattr(messaging, "publish", broken)
    with fails("UNAVAILABLE"):
        await world.end(ann, call)
    assert (await world.row(call)).status == "ACTIVE"


async def test_another_member_cannot_end_it(world, fails):
    call, [_, _, cem], _ = await talking(world)
    with fails("PERMISSION_DENIED"):
        await world.end(cem, call)


async def test_without_group_only_the_person_who_started_it_can_end_it(world, fails):
    call, [ann, ben, _], _ = await talking(world)
    world.group.down = True
    with fails("UNAVAILABLE"):
        await world.end(ann, call)
    assert (await world.end(ben, call)).status == c.CALL_STATUS_ENDED


async def mute(world, account_id, call, audio, video) -> c.Participant:
    return (await world.ask(account_id, "SetMediaState", c.SetMediaStateRequest(
        group_id=call.group_id, call_id=call.call_id, audio_muted=audio, video_muted=video))).participant


async def test_muting_is_shown_to_the_others_and_forgotten_when_coming_back(world, fails):
    call, [ann, ben, cem], _ = await talking(world)
    await mute(world, ann, call, True, False)
    [shown] = [p for p in (await world.view(ben, call)).participants if p.account_id == ann]
    assert shown.audio_muted and not shown.video_muted
    with fails("FAILED_PRECONDITION"):
        await mute(world, cem, call, True, True)
    await world.leave(ann, call)
    with fails("FAILED_PRECONDITION"):
        await mute(world, ann, call, False, False)
    await world.enter(ann, call)
    [shown] = [p for p in (await world.view(ben, call)).participants if p.account_id == ann]
    assert not shown.audio_muted
    await world.end(ben, call)
    with fails("FAILED_PRECONDITION", "CALL_ENDED"):
        await mute(world, ann, call, True, True)


async def test_an_audio_call_has_no_camera(world, fails):
    group_id, [ann, *_] = world.group_of()
    call = await world.start(ann, group_id, c.CALL_KIND_AUDIO)
    [me] = [p for p in (await world.admit(ann, call)).call.participants if p.account_id == ann]
    assert me.video_muted and not me.audio_muted
    with fails("INVALID_ARGUMENT"):
        await mute(world, ann, call, False, False)
    assert (await mute(world, ann, call, True, True)).audio_muted


async def test_the_call_ends_after_its_hour_for_everybody(world, fails):
    call, [ann, ben, _], tokens = await talking(world)
    now = dt.datetime.now(dt.UTC)
    await world.change(call, start_time=now - dt.timedelta(hours=1, seconds=1), end_deadline=now - dt.timedelta(seconds=1))
    with fails("FAILED_PRECONDITION", "CALL_ENDED"):
        await world.admit(ann, call)
    await world.sweep()
    assert (await world.row(call)).end_reason == "DEADLINE" and not world.livekit.open
    with pytest.raises(Refused):
        world.livekit.connect(tokens[0])
    assert (await world.start(ben, call.group_id)).call_id != call.call_id


async def test_a_seat_that_nobody_uses_is_free_again(world):
    group_id, [ann, ben, cem] = world.group_of(seats=2)
    call = await world.start(ann, group_id)
    await world.enter(ann, call)
    token = (await world.admit(ben, call)).access_token  # and then nothing
    await world.change_seat(call, ben, connect_deadline=dt.datetime.now(dt.UTC) - dt.timedelta(seconds=1))
    await world.sweep()
    assert (await world.states(ann, call))[ben] == "LEFT"
    with pytest.raises(Refused):
        world.livekit.connect(token)


async def test_somebody_who_loses_the_network_keeps_the_seat_for_a_while(world):
    call, [ann, ben, _], tokens = await talking(world)
    await world.upkeep.compare()
    room, name = world.livekit.connect(tokens[0])
    world.livekit.open[room].discard(name)
    await world.upkeep.compare()
    [gone] = [s for s in await world.seats(call) if s.account_id == ann]
    assert gone.absent_since and gone.end_time is None
    # Back in time: nothing happened.
    world.livekit.connect(tokens[0])
    await world.upkeep.compare()
    assert not any(s.absent_since for s in await world.seats(call))
    world.livekit.open[room].discard(name)
    await world.upkeep.compare()
    await world.change_seat(call, ann, absent_since=dt.datetime.now(dt.UTC) - dt.timedelta(seconds=11))
    await world.sweep()
    assert (await world.states(ben, call))[ann] == "LEFT"


async def test_after_a_restart_of_livekit_the_people_join_again(world):
    call, [ann, ben, _], tokens = await talking(world)
    await world.upkeep.compare()
    world.livekit.open.clear()
    await world.upkeep.compare()
    assert all(s.absent_since for s in await world.seats(call))
    with pytest.raises(Refused):
        world.livekit.connect(tokens[0])
    await world.enter(ann, call)
    await world.upkeep.compare()
    assert [s.account_id for s in await world.seats(call) if not s.absent_since] == [ann]


async def test_a_room_without_an_open_call_is_closed(world):
    call, [ann, ben, _], _ = await talking(world)
    await world.end(ben, call)
    await world.sweep()
    world.livekit.open |= {f"call-{call.call_id}": {"x"}, f"call-{uuid.uuid4()}": set(), "not-ours": {"y"}}
    await world.upkeep.compare()
    await world.upkeep.settle()
    assert world.livekit.open == {"not-ours": {"y"}}
