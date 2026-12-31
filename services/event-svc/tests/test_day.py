"""Circle Day: who is on the way, who has arrived, and what belongs to the day (CU-260)."""
from __future__ import annotations

import asyncio
import datetime as dt
import uuid

import grpc
import pytest
from conftest import ahead

from circleup.event.v1 import event_pb2 as e
from circleup.group.v1 import group_pb2 as g
from event_svc.day import expenses
from event_svc.models import Event

ON_THE_WAY, ARRIVED = e.JOURNEY_STEP_ON_THE_WAY, e.JOURNEY_STEP_ARRIVED


def steps(day: e.CircleDay) -> list[tuple[str, int]]:
    return [(j.account_id, j.step) for j in day.journeys]


async def soon(world, people, group_id, **values) -> e.Event:
    return await world.create(people[0], group_id, **({"start_time": ahead(hours=1)} | values))


async def test_leaving_and_arriving(world):
    group_id, (olga, ann, ben) = world.new_group()
    event = await soon(world, (olga,), group_id)
    assert steps(await world.day(ben, event)) == []
    await world.answer(ann, event, "NO")
    left = await world.go(ann, event, "ON_THE_WAY")
    assert steps(left) == [(ann, ON_THE_WAY)] and not left.journeys[0].HasField("arrive_time")
    # Whoever sets off is coming, whatever they had answered.
    seen = await world.get(ann, event)
    assert (seen.my_rsvp, seen.rsvp_counts, seen.version) == (e.RSVP_ANSWER_YES, e.RsvpCounts(yes=1), 1)
    await world.go(ben, event, "ON_THE_WAY")
    await world.go(ben, event, "ARRIVED")
    there = await world.go(ann, event, "ARRIVED")
    # The first to arrive comes first, not the first to leave.
    assert steps(there) == [(ben, ARRIVED), (ann, ARRIVED)]
    assert there.journeys[1].leave_time == left.journeys[0].leave_time
    assert await world.day(olga, event) == there


async def test_the_first_time_counts(world):
    group_id, (olga, ann, _) = world.new_group()
    event = await soon(world, (olga,), group_id)
    left = await world.go(ann, event, "ON_THE_WAY")
    assert await world.go(ann, event, "ON_THE_WAY") == left
    there = await world.go(ann, event, "ARRIVED")
    assert await world.go(ann, event, "ARRIVED") == there


async def test_mistakes_can_be_taken_back(world):
    group_id, (olga, ann, _) = world.new_group()
    event = await soon(world, (olga,), group_id)
    left = await world.go(ann, event, "ON_THE_WAY")
    await world.go(ann, event, "ARRIVED")
    assert await world.go(ann, event, "ON_THE_WAY") == left
    assert steps(await world.go(ann, event, "NONE")) == [] == steps(await world.go(ann, event, "NONE"))
    assert steps(await world.go(ann, event, "ARRIVED")) == [(ann, ARRIVED)]
    assert (await world.go(ann, event, "ON_THE_WAY")).journeys[0].HasField("leave_time")


async def test_a_late_repeat_does_not_undo_an_arrival(world, fails):
    group_id, (olga, ann, _) = world.new_group()
    event, key = await soon(world, (olga,), group_id), str(uuid.uuid4())
    first = await world.go(ann, event, "ON_THE_WAY", key)
    await world.go(ann, event, "ARRIVED")
    assert await world.go(ann, event, "ON_THE_WAY", key) == first
    assert steps(await world.day(ann, event)) == [(ann, ARRIVED)]
    with fails("ABORTED", "IDEMPOTENCY_KEY_REUSED"):
        await world.go(ann, event, "NONE", key)


async def test_only_members_of_an_active_group(world, fails):
    group_id, (olga, ann, _) = world.new_group()
    event, stranger = await soon(world, (olga,), group_id), str(uuid.uuid4())
    for refused in (world.go(stranger, event, "ON_THE_WAY"), world.day(stranger, event)):
        with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
            await refused
    other_group, (other, *_) = world.new_group()
    elsewhere = e.Event(group_id=other_group, event_id=event.event_id)
    for refused in (world.go(other, elsewhere, "ON_THE_WAY"), world.day(other, elsewhere)):
        with fails("NOT_FOUND"):
            await refused
    with fails("INVALID_ARGUMENT"):
        await world.go(ann, event, "UNSPECIFIED")
    world.group.groups[group_id].status = g.GROUP_STATUS_RESTRICTED
    with fails("FAILED_PRECONDITION", "GROUP_NOT_ACTIVE"):
        await world.go(ann, event, "ON_THE_WAY")


async def test_who_leaves_the_group_is_not_shown(world):
    group_id, (olga, ann, _) = world.new_group()
    event = await soon(world, (olga,), group_id)
    await world.go(ann, event, "ARRIVED")
    world.group.groups[group_id].members.remove(ann)
    assert steps(await world.day(olga, event)) == []


async def test_only_around_the_event(world, fails):
    group_id, (olga, ann, _) = world.new_group()
    early = await world.create(olga, group_id, start_time=ahead(hours=13))
    with fails("FAILED_PRECONDITION", "JOURNEY_TOO_EARLY"):
        await world.go(ann, early, "ON_THE_WAY")
    await world.pass_time(early, hours=2)
    await world.go(ann, early, "ON_THE_WAY")
    # Without an end, twelve hours after its start.
    await world.pass_time(early, hours=22)
    await world.go(ann, early, "ARRIVED")
    await world.pass_time(early, hours=2)
    with fails("FAILED_PRECONDITION", "EVENT_NOT_OPEN"):
        await world.go(ann, early, "NONE")
    assert steps(await world.day(olga, early)) == [(ann, ARRIVED)]  # The story stays.
    ended = await soon(world, (olga,), group_id, end_time=ahead(hours=2))
    await world.pass_time(ended, hours=3)
    cancelled = await soon(world, (olga,), group_id)
    await world.cancel(olga, cancelled)
    for event in (ended, cancelled):
        with fails("FAILED_PRECONDITION", "EVENT_NOT_OPEN"):
            await world.go(ann, event, "ON_THE_WAY")


async def test_which_time_belongs_to_the_day(world):
    group_id, (olga, *_) = world.new_group()
    start, hour = ahead(hours=5), dt.timedelta(hours=1)

    async def times(**values) -> list[dt.timedelta]:
        day = await world.day(olga, await world.create(olga, group_id, start_time=start, **values))
        return [getattr(day, name).ToDatetime(dt.timezone.utc) - start for name in (
            "journey_open_time", "journey_close_time", "photo_start_time", "photo_end_time")]

    assert await times(end_time=start + 4 * hour) == [-12 * hour, 4 * hour, -3 * hour, 28 * hour]
    assert await times() == [-12 * hour, 12 * hour, -3 * hour, 36 * hour]


@pytest.mark.parametrize(("start", "end", "zone", "expected"), [
    # Dinner until late: the date of the event counts, although noon in UTC is long over when it begins.
    ("06-01T16:30", "06-01T18:00", "Asia/Kolkata", ("06-01T00:00", "06-02T00:00")),
    # Past midnight there: both dates.
    ("06-01T16:30", "06-01T19:30", "Asia/Kolkata", ("06-01T00:00", "06-03T00:00")),
    # Before dawn there it is still the day before in UTC.
    ("05-31T22:30", None, "Asia/Kolkata", ("05-31T19:30", "06-02T00:00")),
    # An evening in the west is already the next day in UTC.
    ("06-02T04:00", "06-02T06:00", "America/Los_Angeles", ("06-01T00:00", "06-02T09:00")),
], ids=("late dinner", "past midnight", "before dawn", "in the west"))
def test_which_dates_of_expenses_belong_to_the_day(start, end, zone, expected):
    def moment(text: str) -> dt.datetime:
        return dt.datetime.fromisoformat(f"2030-{text}:00+00:00")

    event = Event(start_time=moment(start), end_time=moment(end) if end else None, time_zone=zone)
    assert expenses(event) == tuple(map(moment, expected))


async def test_an_event_that_moves_starts_anew(world):
    group_id, (olga, ann, _) = world.new_group()
    event = await soon(world, (olga,), group_id)
    await world.go(ann, event, "ON_THE_WAY")
    event = await world.change(olga, event, title="Lunch")
    assert steps(await world.day(olga, event)) == [(ann, ON_THE_WAY)]
    await world.change(olga, event, start_time=ahead(hours=3))
    assert steps(await world.day(olga, event)) == []


async def test_everybody_at_once(world):
    group_id, people = world.new_group(6)
    event = await soon(world, people, group_id)
    await asyncio.gather(*(world.go(p, event, s) for p in people for s in ("ON_THE_WAY", "ARRIVED")))
    assert sorted(j.account_id for j in (await world.day(people[0], event)).journeys) == sorted(people)
    done = await asyncio.gather(world.go(people[1], event, "NONE"), world.cancel(people[0], event), return_exceptions=True)
    assert not isinstance(done[1], BaseException)
    assert not isinstance(done[0], BaseException) or isinstance(done[0], grpc.aio.AioRpcError)
