"""Creating, reading, changing and cancelling events (CU-096)."""
from __future__ import annotations

import asyncio
import datetime as dt
import uuid
from zoneinfo import ZoneInfo

import grpc
import pytest
from conftest import CHANGED, ahead, stamp

from circleup.call.v1 import call_pb2 as c
from circleup.event.v1 import event_pb2 as e
from circleup.group.v1 import group_pb2 as g
from circleup_grpc import error_reason

NOTIFY, CALL = e.START_ACTION_NOTIFY, e.START_ACTION_CALL


def next_year_at(zone: str, month: int, day: int, hour: int) -> dt.datetime:
    return dt.datetime(ahead().year + 1, month, day, hour, tzinfo=ZoneInfo(zone))


async def test_an_event_is_stored_as_it_was_given(world):
    group_id, (owner, member, _) = world.new_group()
    start = ahead(days=3)
    event = await world.create(
        member, group_id, title="  Dinner ", description="Bring\nfood", start_time=start, end_time=start + dt.timedelta(hours=2),
        place=e.Place(name="Cafe", address="1 Main Road", latitude=0.0, longitude=-12.5), start_action=CALL,
        reminder_minutes_before=[10, 60, 10])
    assert event == e.Event(
        event_id=event.event_id, group_id=group_id, title="Dinner", description="Bring\nfood", start_time=stamp(start),
        end_time=stamp(start + dt.timedelta(hours=2)), time_zone="Asia/Kolkata", status=e.EVENT_STATUS_SCHEDULED,
        place=e.Place(name="Cafe", address="1 Main Road", latitude=0.0, longitude=-12.5), start_action=CALL,
        call_kind=c.CALL_KIND_AUDIO, reminder_minutes_before=[60, 10], creator_account_id=member, version=1,
        rsvp_counts=e.RsvpCounts())
    assert await world.get(owner, event) == event


async def test_no_place_and_no_end_are_left_out(world):
    group_id, (owner, *_) = world.new_group()
    event = await world.create(owner, group_id, place=e.Place())
    assert not event.HasField("place") and not event.HasField("end_time") and not event.call_kind


@pytest.mark.parametrize("values", [
    {"title": " "}, {"title": "x" * 201}, {"title": "a\nb"}, {"title": "a\x00"}, {"description": "x" * 4001},
    {"description": "\x00"}, {"time_zone": ""}, {"time_zone": "IST"}, {"time_zone": "+05:30"}, {"time_zone": "../etc/passwd"},
    {"start_action": 0}, {"start_action": 9}, {"call_kind": c.CALL_KIND_AUDIO}, {"start_action": CALL, "call_kind": 9},
    {"place": e.Place(latitude=1)}, {"place": e.Place(latitude=91, longitude=0)}, {"place": e.Place(name="x" * 201)},
    {"place": e.Place(latitude=float("nan"), longitude=0)}, {"place": e.Place(address="x" * 501)},
    {"reminder_minutes_before": [0]}, {"reminder_minutes_before": [-5]}, {"reminder_minutes_before": [40321]},
    {"reminder_minutes_before": [1, 2, 3, 4, 5, 6]}, {"start_time": None}, {"start_time": ahead(seconds=-5)},
    {"start_time": ahead(days=1900)}, {"end_time": ahead(hours=1)}, {"start_time": {"seconds": 10**12}},
    {"end_time": {"seconds": 10**12}},
], ids=str)
async def test_what_an_event_cannot_be(world, fails, values):
    group_id, (owner, *_) = world.new_group()
    with fails("INVALID_ARGUMENT"):
        await world.create(owner, group_id, **values)


@pytest.mark.parametrize(("zone", "winter_month", "summer_month"), [("Europe/Berlin", 1, 7), ("America/New_York", 1, 7)])
async def test_the_local_time_is_right_on_both_sides_of_a_daylight_saving_change(world, zone, winter_month, summer_month):
    """19:00 stays 19:00 on the wall, although it is another moment in UTC."""
    group_id, (owner, *_) = world.new_group()
    offsets = set()
    for month in (winter_month, summer_month):
        local = next_year_at(zone, month, 15, 19)
        event = await world.get(owner, await world.create(owner, group_id, start_time=local, time_zone=zone))
        assert event.time_zone == zone
        shown = event.start_time.ToDatetime(tzinfo=dt.timezone.utc).astimezone(ZoneInfo(event.time_zone))
        assert (shown.month, shown.day, shown.hour) == (month, 15, 19)
        offsets.add(shown.utcoffset())
    assert len(offsets) == 2


async def test_moving_an_event_across_a_daylight_saving_change_keeps_its_zone(world):
    group_id, (owner, *_) = world.new_group()
    event = await world.create(owner, group_id, start_time=next_year_at("Europe/Berlin", 3, 1, 19), time_zone="Europe/Berlin")
    moved = await world.change(owner, event, start_time=next_year_at("Europe/Berlin", 4, 20, 19))
    assert moved.time_zone == "Europe/Berlin"
    before, after = (x.start_time.ToDatetime(tzinfo=dt.timezone.utc) for x in (event, moved))
    assert (before.hour, after.hour) == (18, 17)


async def test_the_hour_that_happens_twice_is_not_ambiguous(world):
    """When the clocks go back, 01:30 in New York comes twice, an hour apart. The exact moment is kept."""
    group_id, (owner, *_) = world.new_group()
    year = ahead().year + 1
    first_sunday = next(d for d in range(1, 8) if dt.date(year, 11, d).weekday() == 6)
    both = [dt.datetime(year, 11, first_sunday, 1, 30, tzinfo=ZoneInfo("America/New_York"), fold=fold) for fold in (0, 1)]
    events = [await world.create(owner, group_id, start_time=t.astimezone(dt.timezone.utc), time_zone="America/New_York")
              for t in both]
    assert events[1].start_time.seconds - events[0].start_time.seconds == 3600


# --- Access -------------------------------------------------------------------------------------------

async def test_only_members_reach_a_groups_events(world, fails):
    group_id, (owner, member, _) = world.new_group()
    other_group, (stranger, *_) = world.new_group()
    event = await world.create(member, group_id)
    for action in (world.create(stranger, group_id), world.get(stranger, event), world.change(stranger, event, title="x"),
                   world.cancel(stranger, event)):
        with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
            await action
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await world.call(stranger, "ListEvents", e.ListEventsRequest(group_id=group_id))
    # Through one's own group.
    disguised = e.Event(group_id=other_group, event_id=event.event_id, version=1)
    for action in (world.get(stranger, disguised), world.change(stranger, disguised, title="x"),
                   world.cancel(stranger, disguised)):
        with fails("NOT_FOUND"):
            await action
    assert (await world.get(owner, event)).version == 1
    with fails("UNAUTHENTICATED"):
        await world.get(None, event)


@pytest.mark.parametrize("event_id", ["", "x", str(uuid.UUID(int=0))])
async def test_an_unknown_event(world, fails, event_id):
    group_id, (owner, *_) = world.new_group()
    with fails("NOT_FOUND"):
        await world.get(owner, e.Event(group_id=group_id, event_id=event_id))


async def test_without_an_answer_from_group_nothing_is_allowed(world, fails):
    group_id, (owner, *_) = world.new_group()
    event = await world.create(owner, group_id)
    world.group.down = True
    for action in (world.create(owner, group_id), world.get(owner, event), world.change(owner, event, title="x"),
                   world.cancel(owner, event), world.call(owner, "ListEvents", e.ListEventsRequest(group_id=group_id))):
        with fails("UNAVAILABLE"):
            await action
    world.group.down = False
    assert await world.get(owner, event) == event


async def test_only_the_creator_and_the_owner_change_an_event(world, fails):
    group_id, (owner, creator, member) = world.new_group()
    event = await world.create(creator, group_id)
    for action in (world.change(member, event, title="x"), world.cancel(member, event)):
        with fails("PERMISSION_DENIED"):
            await action
    event = await world.change(creator, event, title="Lunch")
    event = await world.change(owner, event, title="Breakfast")
    assert (event.title, event.version, event.creator_account_id) == ("Breakfast", 3, creator)
    # The former owner loses the right with the role, the creator keeps their own.
    world.group.groups[group_id].owner = member
    with fails("PERMISSION_DENIED"):
        await world.change(owner, event, title="x")
    assert (await world.cancel(creator, event)).status == e.EVENT_STATUS_CANCELLED


@pytest.mark.parametrize("status", [g.GROUP_STATUS_PENDING, g.GROUP_STATUS_RESTRICTED])
async def test_in_a_group_with_too_few_members_an_event_can_only_be_cancelled(world, fails, status):
    group_id, (owner, member, _) = world.new_group()
    event = await world.create(member, group_id)
    world.group.groups[group_id].status = status
    for action in (world.create(owner, group_id), world.change(owner, event, title="x"),
                   world.change(member, event, reminders=e.ReminderSchedule())):
        with fails("FAILED_PRECONDITION", "GROUP_NOT_ACTIVE"):
            await action
    assert (await world.get(owner, event)).version == 1
    assert (await world.cancel(member, event)).status == e.EVENT_STATUS_CANCELLED


@pytest.mark.parametrize("status", [g.GROUP_STATUS_SUSPENDED, g.GROUP_STATUS_CLOSED])
async def test_in_a_suspended_or_closed_group_nothing_is_possible(world, fails, status):
    group_id, (owner, *_) = world.new_group()
    event = await world.create(owner, group_id)
    world.group.groups[group_id].status = status
    for action in (world.get(owner, event), world.change(owner, event, title="x"), world.cancel(owner, event)):
        with fails("FAILED_PRECONDITION", "GROUP_NOT_ACTIVE"):
            await action


# --- Changes ------------------------------------------------------------------------------------------

async def test_what_a_change_leaves_out_stays(world):
    group_id, (owner, *_) = world.new_group()
    event = await world.create(owner, group_id, description="d", place=e.Place(name="Cafe"), start_action=CALL,
                               call_kind=c.CALL_KIND_VIDEO, reminder_minutes_before=[60])
    changed = await world.change(owner, event, title="Lunch")
    event.title, event.version = "Lunch", 2
    assert changed == event
    changed = await world.change(owner, changed, place=e.Place(), reminders=e.ReminderSchedule(), description="")
    assert not changed.HasField("place") and not changed.reminder_minutes_before and not changed.description
    changed = await world.change(owner, changed, start_action=NOTIFY)
    assert changed.call_kind == c.CALL_KIND_UNSPECIFIED
    changed = await world.change(owner, changed, start_action=CALL)
    assert changed.call_kind == c.CALL_KIND_AUDIO


@pytest.mark.parametrize("values", [
    {"title": ""}, {"time_zone": "Mars/Base"}, {"start_time": ahead(hours=-1)}, {"start_time": ahead(days=9)},
    {"end_time": ahead(days=1)}, {"start_action": 0}, {"call_kind": c.CALL_KIND_VIDEO}, {"call_kind": 0},
    {"reminders": e.ReminderSchedule(minutes_before=[0])},
], ids=str)
async def test_an_impossible_change_changes_nothing(world, fails, values):
    group_id, (owner, *_) = world.new_group()
    event = await world.create(owner, group_id, end_time=ahead(days=3))
    with fails("INVALID_ARGUMENT"):
        await world.change(owner, event, **values)
    assert await world.get(owner, event) == event


async def test_of_simultaneous_changes_one_wins(world):
    group_id, (owner, creator, _) = world.new_group()
    event = await world.create(creator, group_id)
    results = await asyncio.gather(*(world.change((owner, creator)[i % 2], event, title=f"Title {i}") for i in range(8)),
                                   return_exceptions=True)
    (winner,) = [r for r in results if isinstance(r, e.Event)]
    lost = [r for r in results if isinstance(r, grpc.aio.AioRpcError)]
    assert len(lost) == 7 and {error_reason(r) for r in lost} == {"STALE_VERSION"}
    assert await world.get(owner, event) == winner and winner.version == 2


async def test_a_repeated_request_has_one_effect(world, fails):
    group_id, (owner, member, _) = world.new_group()
    request, key = world.request(group_id), str(uuid.uuid4())
    replies = await asyncio.gather(*(world.call(member, "CreateEvent", request, key) for _ in range(5)))
    assert len({r.event.event_id for r in replies}) == 1
    listed = await world.call(owner, "ListEvents", e.ListEventsRequest(group_id=group_id))
    assert len(listed.events) == 1
    event, key = replies[0].event, str(uuid.uuid4())
    first = await world.change(owner, event, key, start_time=ahead(days=5))
    assert await world.change(owner, event, key, start_time=first.start_time) == first
    await world.run_jobs()
    assert world.told(event, CHANGED) == [[member]]
    with fails("ABORTED", "IDEMPOTENCY_KEY_REUSED"):
        await world.change(owner, event, key, title="x")
    # A repeat is refused like any other request once its sender has left.
    world.group.groups[group_id].members.remove(owner)
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await world.change(owner, event, key, start_time=first.start_time)


async def test_a_cancelled_event_is_not_changed_again(world, fails):
    group_id, (owner, member, _) = world.new_group()
    event = await world.create(member, group_id)
    cancelled = await world.cancel(owner, event)
    assert (cancelled.status, cancelled.version) == (e.EVENT_STATUS_CANCELLED, 2)
    assert await world.cancel(member, event) == cancelled
    with fails("FAILED_PRECONDITION", "EVENT_NOT_OPEN"):
        await world.change(member, cancelled, title="x")
    await world.run_jobs()
    assert world.told(event, CHANGED) == [[member]]


async def test_an_event_that_is_over_is_neither_changed_nor_cancelled(world, fails):
    group_id, (owner, *_) = world.new_group()
    event = await world.create(owner, group_id, end_time=ahead(days=3))
    await world.pass_time(event, days=4)
    assert (await world.get(owner, event)).status == e.EVENT_STATUS_ENDED
    for action in (world.change(owner, event, title="x"), world.cancel(owner, event)):
        with fails("FAILED_PRECONDITION", "EVENT_NOT_OPEN"):
            await action


# --- Who hears of a change ----------------------------------------------------------------------------

@pytest.mark.parametrize("values", [
    {"start_time": ahead(days=4)}, {"end_time": ahead(days=5)}, {"time_zone": "Europe/Berlin"}, {"place": e.Place(name="Park")},
    {"start_action": CALL},
], ids=lambda v: next(iter(v)))
async def test_a_new_time_place_or_start_action_is_told_to_those_concerned(world, values):
    group_id, (owner, creator, yes, maybe, no, silent) = world.new_group(6)
    event = await world.create(creator, group_id)
    for account, answer in ((yes, "YES"), (maybe, "MAYBE"), (no, "NO")):
        await world.answer(account, event, answer)
    changed = await world.change(owner, event, **values)
    await world.run_jobs()
    assert world.told(event, CHANGED) == [sorted([creator, yes, maybe])]
    (message,) = world.notification.about(event.event_id, CHANGED)
    assert dict(message.data) == {"event_id": event.event_id, "group_id": group_id, "change": "CHANGED"}
    await world.cancel(creator, changed)
    await world.run_jobs()
    assert sorted(world.told(event, CHANGED)[1]) == sorted([yes, maybe])


async def test_other_changes_are_told_to_nobody(world):
    group_id, (owner, creator, member) = world.new_group()
    event = await world.create(creator, group_id, place=e.Place(name="Cafe"))
    await world.answer(member, event, "YES")
    changed = await world.change(owner, event, title="Lunch", description="d",
                                 reminders=e.ReminderSchedule(minutes_before=[5]))
    same = await world.change(owner, changed, place=e.Place(name="Cafe"), start_time=changed.start_time, title="Lunch")
    assert same == changed, "a request that changes nothing gives no new version"
    await world.run_jobs()
    assert world.told(event, CHANGED) == []


async def test_who_has_left_is_not_told(world):
    group_id, (owner, creator, member) = world.new_group()
    event = await world.create(creator, group_id)
    await world.answer(member, event, "YES")
    world.group.groups[group_id].members.remove(creator)
    await world.cancel(owner, event)
    await world.run_jobs()
    assert world.told(event, CHANGED) == [[member]]


# --- Lists --------------------------------------------------------------------------------------------

async def test_a_list_has_pages_in_the_order_of_time(world, fails):
    group_id, (owner, *_) = world.new_group()
    other_group, (other, *_) = world.new_group()
    await world.create(other, other_group)
    same, late = ahead(days=2), ahead(days=9)
    events = [await world.create(owner, group_id, start_time=start) for start in (late, same, same, same, ahead(days=1))]

    async def page(**values):
        return await world.call(owner, "ListEvents", e.ListEventsRequest(group_id=group_id, **values))

    found, token = [], ""
    while True:
        reply = await page(page_size=2, page_token=token)
        assert len(reply.events) <= 2
        found += reply.events
        token = reply.next_page_token
        if not token:
            break
    assert [x.event_id for x in found] == [
        events[4].event_id, *sorted(x.event_id for x in events[1:4]), events[0].event_id]
    assert [x.event_id for x in (await page(start_after=same)).events] == [events[0].event_id]
    assert [x.event_id for x in (await page(start_before=same)).events] == [events[4].event_id]
    for bad in ({"page_size": -1}, {"page_token": "x"}, {"page_token": "WyJhIl0="}, {"page_token": "WzEsMl0="}):
        with fails("INVALID_ARGUMENT"):
            await page(**bad)
