"""CU-102: starting, viewing, admission and tokens."""
from __future__ import annotations

import datetime as dt
import uuid

import jwt
import pytest
from fakes import KEY, SECRET, Circle, Refused

from circleup.call.v1 import call_pb2 as c
from circleup.group.v1 import group_pb2 as g


def claims_of(token: str) -> dict:
    return jwt.decode(token, SECRET, algorithms=["HS256"], issuer=KEY)


async def test_starting_rings_the_others_and_joins_nobody(world):
    group_id, [ann, ben, cem] = world.group_of()
    call = await world.start(ann, group_id)
    assert (call.status, call.initiator_account_id, call.maximum_participants) == (c.CALL_STATUS_RINGING, ann, 8)
    assert call.end_deadline.ToDatetime() - call.start_time.ToDatetime() == dt.timedelta(hours=1)
    assert await world.states(cem, call) == {ben: "RINGING", cem: "RINGING"}
    assert not world.livekit.open and not await world.seats(call)
    assert (await world.start(ben, group_id, c.CALL_KIND_AUDIO)) == await world.view(ann, call), "the open call is returned"


async def test_a_group_can_only_tighten_the_limits(world):
    group_id, [ann, *_] = world.group_of(seats=3, seconds=600)
    call = await world.start(ann, group_id)
    assert call.maximum_participants == 3
    assert call.end_deadline.ToDatetime() - call.start_time.ToDatetime() == dt.timedelta(minutes=10)
    group_id, [ann, *_] = world.group_of(seats=50, seconds=90_000)
    call = await world.start(ann, group_id)
    assert call.maximum_participants == 8
    assert call.end_deadline.ToDatetime() - call.start_time.ToDatetime() == dt.timedelta(hours=1)


async def test_the_call_is_active_once_somebody_answers(world):
    group_id, [ann, ben, _] = world.group_of()
    call = await world.start(ann, group_id)
    assert (await world.admit(ann, call)).call.status == c.CALL_STATUS_RINGING
    reply = await world.admit(ben, call)
    assert reply.call.status == c.CALL_STATUS_ACTIVE and not reply.join_with_media_off
    assert {p.account_id for p in reply.call.participants if p.status == c.PARTICIPANT_STATUS_JOINED} == {ann, ben}


@pytest.mark.parametrize(("kind", "sources"), [(c.CALL_KIND_VIDEO, ["microphone", "camera"]),
                                               (c.CALL_KIND_AUDIO, ["microphone"])])
async def test_a_token_is_for_one_person_one_room_and_a_short_time(world, kind, sources):
    group_id, [ann, *_] = world.group_of()
    call = await world.start(ann, group_id, kind)
    reply = await world.admit(ann, call)
    claims = claims_of(reply.access_token)
    [seat] = await world.seats(call)
    assert claims["sub"] == f"{ann}_{seat.seat_id}"
    # Everything the token allows. A new right would show up here.
    video = {name: value for name, value in claims["video"].items() if value not in (False, None)}
    assert video == {"roomJoin": True, "room": f"call-{call.call_id}", "canSubscribe": True, "canPublish": True,
                     "canPublishSources": sources}
    # LiveKit allows data messages unless the token says no.
    assert claims["video"]["canPublishData"] is False
    assert not {"sip", "agent", "inference", "roomConfig"} & set(claims)
    assert claims["exp"] - claims["nbf"] <= 31 and reply.token_expire_time.seconds == pytest.approx(claims["exp"], abs=1)
    assert reply.server_url == "wss://livekit.test"


async def test_joining_again_keeps_the_seat(world):
    group_id, [ann, ben, _] = world.group_of()
    call = await world.start(ann, group_id)
    first, second = await world.admit(ben, call), await world.admit(ben, call)
    assert claims_of(first.access_token)["sub"] == claims_of(second.access_token)["sub"]
    assert len(await world.seats(call)) == 1


async def test_a_full_call_admits_nobody_else(world, fails):
    group_id, people = world.group_of(5, seats=2)
    call = await world.start(people[0], group_id)
    for person in people[:2]:
        await world.enter(person, call)
    with fails("RESOURCE_EXHAUSTED", "CALL_FULL"):
        await world.admit(people[2], call)
    # A seat is free again once LiveKit confirmed that its holder is out.
    await world.leave(people[1], call)
    await world.sweep()
    await world.enter(people[2], call)


async def test_nobody_joins_an_ended_or_unknown_call_or_one_of_another_group(world, fails):
    (one, [ann, ben, _]), (two, _) = world.group_of(), world.group_of()
    world.group.groups[two].members.append(ann)
    call = await world.start(ann, one)
    with fails("NOT_FOUND"):
        await world.ask(ann, "JoinCall", c.JoinCallRequest(group_id=two, call_id=call.call_id))
    with fails("NOT_FOUND"):
        await world.ask(ann, "GetCall", c.GetCallRequest(group_id=two, call_id=call.call_id))
    with fails("NOT_FOUND"):
        await world.ask(ann, "JoinCall", c.JoinCallRequest(group_id=one, call_id=str(uuid.uuid4())))
    await world.end(ann, call)
    with fails("FAILED_PRECONDITION", "CALL_ENDED"):
        await world.admit(ben, call)
    await world.sweep()
    assert not world.livekit.open


@pytest.mark.parametrize(("change", "code", "reason"), [
    ({"status": g.GROUP_STATUS_RESTRICTED}, "FAILED_PRECONDITION", "GROUP_NOT_ACTIVE"),
    ({"status": g.GROUP_STATUS_SUSPENDED}, "FAILED_PRECONDITION", "GROUP_NOT_ACTIVE"),
    ({"calls_enabled": False}, "FAILED_PRECONDITION", "FEATURE_DISABLED"),
    ({"inactive": "ann"}, "PERMISSION_DENIED", "ACCOUNT_NOT_ACTIVE"),
    ({"wrong_age": "ann"}, "PERMISSION_DENIED", "AGE_NOT_ELIGIBLE")])
async def test_group_decides_who_may_start_and_join(world, fails, change, code, reason):
    group_id, people = world.group_of()
    call = await world.start(people[1], group_id)
    for name, value in change.items():
        setattr(world.group.groups[group_id], name, {people[0]} if value == "ann" else value)
    with fails(code, reason):
        await world.admit(people[0], call)
    with fails(code, reason):
        await world.start(people[0], group_id)
    assert not await world.seats(call)


async def test_nothing_new_happens_while_group_or_livekit_is_down(world, fails):
    group_id, [ann, ben, _] = world.group_of()
    call = await world.start(ann, group_id)
    world.group.down = True
    for attempt in (world.admit(ben, call), world.start(ben, group_id), world.view(ben, call)):
        with fails("UNAVAILABLE"):
            await attempt
    world.group.down, world.livekit.down = False, True
    with fails("UNAVAILABLE"):
        await world.admit(ben, call)
    assert not await world.seats(call), "a failed admission takes no seat"
    world.livekit.down = False
    await world.enter(ben, call)


async def test_calls_are_listed_newest_first_in_pages(world, fails):
    group_id, [ann, *_] = world.group_of()
    calls = []
    for _ in range(3):
        call = await world.start(ann, group_id)
        await world.end(ann, call)
        calls.insert(0, call.call_id)
    current = await world.start(ann, group_id)

    async def listed(**values):
        return await world.ask(ann, "ListCalls", c.ListCallsRequest(group_id=group_id, **values))

    first = await listed(page_size=3)
    second = await listed(page_size=3, page_token=first.next_page_token)
    assert [call.call_id for call in (*first.calls, *second.calls)] == [current.call_id, *calls]
    assert not second.next_page_token
    assert [call.call_id for call in (await listed(status=c.CALL_STATUS_RINGING)).calls] == [current.call_id]
    with fails("INVALID_ARGUMENT"):
        await listed(page_token="nonsense")
    world.group.groups[group_id] = Circle([])
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await listed()


async def test_bad_requests_are_refused(world, fails):
    group_id, [ann, *_] = world.group_of()
    for request in (c.StartCallRequest(group_id="x", kind=1), c.StartCallRequest(group_id=group_id)):
        with fails("INVALID_ARGUMENT"):
            await world.ask(ann, "StartCall", request)
    with fails("UNAUTHENTICATED"):
        await world.ask(None, "StartCall", c.StartCallRequest(group_id=group_id, kind=1))


async def test_a_room_exists_only_after_an_admission(world):
    group_id, [ann, *_] = world.group_of()
    call = await world.start(ann, group_id)
    token = world.livekit.token(f"call-{call.call_id}", f"{ann}_{uuid.uuid4()}", video=True).value
    with pytest.raises(Refused):
        world.livekit.connect(token)
