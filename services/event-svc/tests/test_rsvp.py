"""Answers to an event (CU-097) and their replay (CU-106)."""
from __future__ import annotations

import asyncio
import uuid

import grpc
import pytest
from conftest import CHANGED, ahead

from circleup.event.v1 import event_pb2 as e
from circleup.group.v1 import group_pb2 as g

YES, NO, MAYBE = e.RSVP_ANSWER_YES, e.RSVP_ANSWER_NO, e.RSVP_ANSWER_MAYBE


async def listed(world, account_id, event, **values) -> e.ListRsvpsResponse:
    return await world.call(account_id, "ListRsvps", e.ListRsvpsRequest(
        group_id=event.group_id, event_id=event.event_id, **values))


async def test_everybody_answers_for_themselves_and_may_change_their_mind(world):
    group_id, (owner, member, silent) = world.new_group()
    event = await world.create(owner, group_id)
    assert (await world.answer(owner, event, "YES")).account_id == owner
    first = await world.answer(member, event, "NO")
    second = await world.answer(member, event, "MAYBE")
    assert (first.answer, second.answer) == (NO, MAYBE)
    assert second.answer_time.ToDatetime() > first.answer_time.ToDatetime()
    seen = await world.get(member, event)
    assert (seen.rsvp_counts, seen.my_rsvp, seen.version) == (e.RsvpCounts(yes=1, maybe=1), MAYBE, 1)
    assert (await world.get(silent, event)).my_rsvp == e.RSVP_ANSWER_UNSPECIFIED
    assert {r.account_id: r.answer for r in (await listed(world, silent, event)).rsvps} == {owner: YES, member: MAYBE}


async def test_the_same_answer_again_changes_nothing(world):
    group_id, (owner, *_) = world.new_group()
    event = await world.create(owner, group_id)
    first = await world.answer(owner, event, "YES")
    assert await world.answer(owner, event, "YES") == first


async def test_a_late_repeat_does_not_undo_a_newer_answer(world, fails):
    """The app sent YES, did not get the answer, the person chose NO, and then the first request is repeated."""
    group_id, (_, member, _) = world.new_group()
    event, key = await world.create(member, group_id), str(uuid.uuid4())
    first = await world.answer(member, event, "YES", key)
    await world.answer(member, event, "NO", str(uuid.uuid4()))
    assert await world.answer(member, event, "YES", key) == first
    assert (await world.get(member, event)).my_rsvp == NO
    with fails("ABORTED", "IDEMPOTENCY_KEY_REUSED"):
        await world.answer(member, event, "MAYBE", key)


async def test_simultaneous_answers_leave_one_per_person(world):
    group_id, people = world.new_group(6)
    event = await world.create(people[0], group_id)
    await asyncio.gather(*(world.answer(p, event, a) for p in people for a in ("YES", "NO", "MAYBE")))
    rsvps = (await listed(world, people[0], event)).rsvps
    assert sorted(r.account_id for r in rsvps) == sorted(people)
    counts = (await world.get(people[0], event)).rsvp_counts
    assert counts.yes + counts.no + counts.maybe == 6


async def test_answering_needs_membership_and_an_active_group(world, fails):
    group_id, (owner, member, _) = world.new_group()
    event, stranger = await world.create(owner, group_id), str(uuid.uuid4())
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await world.answer(stranger, event, "YES")
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await listed(world, stranger, event)
    other_group, (other, *_) = world.new_group()
    with fails("NOT_FOUND"):
        await world.answer(other, e.Event(group_id=other_group, event_id=event.event_id), "YES")
    with fails("INVALID_ARGUMENT"):
        await world.answer(member, event, "UNSPECIFIED")
    group = world.group.groups[group_id]
    group.status = g.GROUP_STATUS_RESTRICTED
    with fails("FAILED_PRECONDITION", "GROUP_NOT_ACTIVE"):
        await world.answer(member, event, "YES")
    assert not (await listed(world, member, event)).rsvps
    group.status, world.group.down = g.GROUP_STATUS_ACTIVE, True
    for action in (world.answer(member, event, "YES"), listed(world, member, event)):
        with fails("UNAVAILABLE"):
            await action


async def test_who_leaves_takes_their_answer_with_them(world, fails):
    group_id, (owner, member, _) = world.new_group()
    event, key = await world.create(owner, group_id), str(uuid.uuid4())
    await world.answer(member, event, "YES", key)
    world.group.groups[group_id].members.remove(member)
    assert (await world.get(owner, event)).rsvp_counts == e.RsvpCounts()
    assert not (await listed(world, owner, event)).rsvps
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await world.answer(member, event, "YES", key)


async def test_a_cancelled_or_finished_event_takes_no_answers(world, fails):
    group_id, (owner, *_) = world.new_group()
    event = await world.create(owner, group_id, end_time=ahead(days=3))
    over = await world.create(owner, group_id, end_time=ahead(days=3))
    await world.cancel(owner, event)
    await world.pass_time(over, days=4)
    for closed in (event, over):
        with fails("FAILED_PRECONDITION", "EVENT_NOT_OPEN"):
            await world.answer(owner, closed, "YES")


async def test_an_answer_and_a_cancellation_at_the_same_moment(world):
    """Either the answer came first and its author is told, or it is refused. Never accepted and forgotten."""
    for _ in range(5):
        group_id, (owner, member, _) = world.new_group()
        event = await world.create(owner, group_id)
        answer, _ = await asyncio.gather(world.answer(member, event, "YES"), world.cancel(owner, event), return_exceptions=True)
        await world.run_jobs()
        refused = isinstance(answer, grpc.aio.AioRpcError)
        assert world.told(event, CHANGED) == ([] if refused else [[member]])


async def test_answers_have_pages(world, fails):
    group_id, people = world.new_group(5)
    event = await world.create(people[0], group_id)
    for person in people:
        await world.answer(person, event, "YES")
    found, token = [], ""
    while True:
        reply = await listed(world, people[0], event, page_size=2, page_token=token)
        found += [r.account_id for r in reply.rsvps]
        token = reply.next_page_token
        if not token:
            break
    assert found == sorted(people)
    with pytest.raises(grpc.aio.AioRpcError):
        await listed(world, people[0], event, page_token="x")
