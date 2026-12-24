"""Reminders and the start of an event (CU-098): who, when, once, and after failures and restarts."""
from __future__ import annotations

import asyncio
import datetime as dt
from zoneinfo import ZoneInfo

import pytest
from conftest import REMINDER, STARTED, ahead

from circleup.call.v1 import call_pb2 as c
from circleup.common.v1 import actions_pb2 as a
from circleup.event.v1 import event_pb2 as e
from circleup.group.v1 import group_pb2 as g
from circleup_events import JobRunner
from event_svc.models import jobs

CALL = e.START_ACTION_CALL


async def due(world, minutes=(60,), members=3, **values):
    """An event whose first reminder is due now, with its group's ID and people."""
    group_id, people = world.new_group(members)
    event = await world.create(people[1], group_id, reminder_minutes_before=minutes, **values)
    await world.pass_time(event, days=2, minutes=-min(minutes) + 1)
    return event, people


async def begun(world, members=3, **values):
    """An event whose start time has just passed."""
    group_id, people = world.new_group(members)
    event = await world.create(people[1], group_id, **values)
    await world.pass_time(event, days=2, seconds=1)
    return event, people


# --- When ---------------------------------------------------------------------------------------------

async def test_reminders_are_due_so_many_minutes_before_the_start(world):
    group_id, (owner, *_) = world.new_group()
    start = ahead(days=2)
    event = await world.create(owner, group_id, start_time=start, reminder_minutes_before=[10, 1440])
    assert await world.reminders(event) == [start - dt.timedelta(minutes=1440), start - dt.timedelta(minutes=10)]
    assert [job.due_time for job in await world.waiting(event, "start")] == [start]
    await world.run_jobs()
    assert world.told(event, REMINDER) == []


async def test_a_reminder_across_a_daylight_saving_change_comes_the_right_time_before(world):
    """The night of the change has 23 hours. A reminder 12 hours before 08:00 comes at 19:00, not at 20:00."""
    group_id, (owner, *_) = world.new_group()
    zone, year = ZoneInfo("Europe/Berlin"), ahead().year + 1
    sunday = max(d for d in range(25, 32) if dt.date(year, 3, d).weekday() == 6)
    event = await world.create(owner, group_id, start_time=dt.datetime(year, 3, sunday, 8, tzinfo=zone),
                               time_zone="Europe/Berlin", reminder_minutes_before=[720])
    (reminder,) = await world.reminders(event)
    assert reminder.astimezone(zone).replace(tzinfo=None) == dt.datetime(year, 3, sunday - 1, 19)


async def test_a_reminder_whose_time_has_passed_is_not_sent_afterwards(world):
    group_id, (owner, *_) = world.new_group()
    event = await world.create(owner, group_id, start_time=ahead(minutes=30), reminder_minutes_before=[60, 10])
    assert len(await world.reminders(event)) == 1
    await world.run_jobs()
    assert world.told(event, REMINDER) == []


# --- Whom ---------------------------------------------------------------------------------------------

async def test_reminded_are_yes_maybe_and_the_creator(world):
    event, (owner, creator, yes, maybe, no, silent) = await due(world, members=6)
    for account, answer in ((yes, "YES"), (maybe, "MAYBE"), (no, "NO")):
        await world.answer(account, event, answer)
    await world.run_jobs()
    assert world.told(event, REMINDER) == [sorted([creator, yes, maybe])]
    (request,) = world.notification.about(event.event_id, REMINDER)
    assert dict(request.data) == {"event_id": event.event_id, "group_id": event.group_id}
    assert request.expire_time.ToDatetime(tzinfo=dt.timezone.utc) > ahead(), "not after the start"


async def test_a_creator_who_said_no_or_has_left_is_not_reminded(world):
    event, (_, creator, member) = await due(world)
    await world.answer(creator, event, "NO")
    await world.run_jobs()
    assert world.told(event, REMINDER) == []
    event, (_, creator, member) = await due(world)
    await world.answer(member, event, "YES")
    world.group.groups[event.group_id].members.remove(creator)
    await world.run_jobs()
    assert world.told(event, REMINDER) == [[member]]


async def test_a_suspended_group_is_not_reminded(world):
    event, _ = await due(world)
    world.group.groups[event.group_id].status = g.GROUP_STATUS_SUSPENDED
    await world.run_jobs()
    assert world.notification.asked == [] and await world.reminders(event) == []


# --- Exactly once -------------------------------------------------------------------------------------

@pytest.mark.parametrize("broken", ["notification", "group"])
async def test_a_reminder_waits_for_services_that_are_down(world, broken):
    event, (_, creator, _) = await due(world)
    service = getattr(world, broken)
    service.down = True
    await world.run_jobs()
    assert world.told(event, REMINDER) == [] and len(await world.reminders(event)) == 1
    service.down = False
    await world.retry_now(event)
    await world.run_jobs()
    await world.run_jobs()
    assert world.told(event, REMINDER) == [[creator]]
    assert len({r.deduplication_id for r in world.notification.asked}) == 1


async def test_a_lost_answer_does_not_remind_twice(world):
    event, (_, creator, _) = await due(world)
    world.notification.mute = True
    await world.run_jobs()
    world.notification.mute = False
    await world.retry_now(event)
    await world.run_jobs()
    assert len(world.notification.asked) == 2
    assert world.told(event, REMINDER) == [[creator]]


async def test_a_crash_after_sending_neither_loses_nor_repeats_the_reminder(world):
    """The process ends after Notification accepted, before the job was marked as done."""
    event, (_, creator, _) = await due(world)

    class Crash(BaseException):
        pass

    async def crash(session, job):
        await world.handlers["remind"](session, job)
        raise Crash

    with pytest.raises(Crash):
        await JobRunner(jobs, world.sessions, {"remind": crash}).run_next()
    assert len(await world.reminders(event)) == 1
    await world.run_jobs()  # the restarted service
    assert len(world.notification.asked) == 2
    assert world.told(event, REMINDER) == [[creator]]


async def test_several_replicas_send_one_reminder(world):
    event, (_, creator, _) = await due(world)
    await asyncio.gather(*(world.run_jobs() for _ in range(5)))
    assert [r.data["event_id"] for r in world.notification.asked] == [event.event_id]


async def test_after_a_long_outage_a_reminder_does_not_come_after_the_start(world):
    event, _ = await due(world)
    await world.pass_time(event, hours=2)
    await world.run_jobs()
    assert world.told(event, REMINDER) == [] and await world.reminders(event) == []


# --- The start ----------------------------------------------------------------------------------------

async def test_at_its_start_every_member_is_told_once(world):
    event, people = await begun(world, end_time=ahead(days=3))
    await asyncio.gather(*(world.run_jobs() for _ in range(3)))
    assert world.told(event, STARTED) == [sorted(people)]
    now = await world.get(people[0], event)
    assert (now.status, now.version) == (e.EVENT_STATUS_STARTED, 2)
    await world.pass_time(event, days=2)
    assert (await world.get(people[0], event)).status == e.EVENT_STATUS_ENDED


async def test_at_its_start_a_call_begins_in_the_creators_name(world):
    event, (_, creator, _) = await begun(world, start_action=CALL, call_kind=c.CALL_KIND_VIDEO)
    world.calls.down = True
    await world.run_jobs()
    world.calls.down, world.calls.mute = False, True
    await world.retry_now(event)
    await world.run_jobs()
    world.calls.mute = False
    await world.retry_now(event)
    await world.run_jobs()
    assert len(world.calls.asked) == 3
    (request,) = world.calls.about(event.event_id)
    assert (request.group_id, request.account_id, request.kind) == (event.group_id, creator, c.CALL_KIND_VIDEO)
    assert world.told(event, STARTED) == []


async def test_a_call_that_nobody_answers_for_is_dropped_when_it_is_too_late(world):
    event, _ = await begun(world, start_action=CALL)
    world.calls.down = True
    await world.run_jobs()
    asked, world.calls.down = len(world.calls.asked), False
    await world.pass_time(event, minutes=5)
    await world.retry_now(event)
    await world.run_jobs()
    assert (len(world.calls.asked), await world.waiting(event, "call")) == (asked, [])


@pytest.mark.parametrize("gone", ["left", "may not call"])
async def test_without_its_creator_a_call_becomes_a_message(world, gone):
    """Decided on 24 December 2026: nobody is rung in the name of somebody who has left."""
    event, people = await begun(world, members=4, start_action=CALL)
    group = world.group.groups[event.group_id]
    if gone == "left":  # nobody has answered: Event still finds somebody who can say who the members are
        group.members.remove(people.pop(1))
    else:
        group.disabled = {a.ACTION_CALL_START}
    await world.run_jobs()
    assert world.calls.asked == [] and world.told(event, STARTED) == [sorted(people)]
    assert (await world.get(people[0], event)).status == e.EVENT_STATUS_STARTED


@pytest.mark.parametrize("action", [e.START_ACTION_NOTIFY, CALL])
async def test_in_a_restricted_group_an_event_starts_silently(world, action):
    event, (owner, *_) = await begun(world, start_action=action)
    world.group.groups[event.group_id].status = g.GROUP_STATUS_RESTRICTED
    await world.run_jobs()
    assert world.calls.asked == [] and world.notification.asked == []
    assert (await world.get(owner, event)).status == e.EVENT_STATUS_STARTED


async def test_the_start_waits_for_group_but_not_for_ever(world):
    event, (owner, *_) = await begun(world)
    world.group.down = True
    await world.run_jobs()
    assert len(await world.waiting(event, "start")) == 1 and world.notification.asked == []
    await world.pass_time(event, hours=1)
    await world.retry_now(event)
    await world.run_jobs()
    world.group.down = False
    assert (await world.get(owner, event)).status == e.EVENT_STATUS_STARTED
    assert world.notification.asked == []
