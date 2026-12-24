"""Reminders follow every change of the event (CU-099), and races between the two (CU-106)."""
from __future__ import annotations

import asyncio
import datetime as dt
import uuid

import pytest
from conftest import CHANGED, REMINDER, STARTED, ahead, stamp
from test_reminders import begun, due

from circleup.common.v1 import actions_pb2 as a
from circleup.event.v1 import event_pb2 as e
from circleup.group.v1 import group_pb2 as g
from event_svc import schedule

CALL = e.START_ACTION_CALL


async def test_a_new_start_time_moves_the_reminders(world):
    group_id, (owner, *_) = world.new_group()
    event, start = await world.create(owner, group_id, reminder_minutes_before=[60, 10]), ahead(days=5)
    moved = await world.change(owner, event, start_time=start)
    assert await world.reminders(event) == [start - dt.timedelta(minutes=60), start - dt.timedelta(minutes=10)]
    assert [job.due_time for job in await world.waiting(event, "start")] == [start]
    back = await world.change(owner, moved, start_time=event.start_time)
    first = event.start_time.ToDatetime(tzinfo=dt.timezone.utc)
    assert await world.reminders(back) == [first - dt.timedelta(minutes=60), first - dt.timedelta(minutes=10)]


async def test_new_reminders_replace_the_old_ones(world):
    group_id, (owner, *_) = world.new_group()
    start = ahead(days=2)
    event = await world.create(owner, group_id, start_time=start, reminder_minutes_before=[60, 10])
    kept = {job.key: job.job_id for job in await world.waiting(event, "remind")}
    changed = await world.change(owner, event, reminders=e.ReminderSchedule(minutes_before=[10, 5]))
    jobs = await world.waiting(event, "remind")
    assert [job.due_time for job in jobs] == [start - dt.timedelta(minutes=10), start - dt.timedelta(minutes=5)]
    assert jobs[0].job_id in kept.values(), "a reminder that stays keeps its job"
    await world.change(owner, changed, reminders=e.ReminderSchedule())
    assert await world.reminders(event) == []


async def test_another_change_leaves_the_reminders_alone(world):
    group_id, (owner, *_) = world.new_group()
    event = await world.create(owner, group_id, reminder_minutes_before=[60])
    before = await world.waiting(event, "remind")
    await world.change(owner, event, title="x", place=e.Place(name="Park"), time_zone="Europe/Berlin")
    assert await world.waiting(event, "remind") == before


async def test_what_was_reminded_already_is_not_repeated_after_a_change(world):
    event, (owner, creator, _) = await due(world, minutes=(60, 30))
    await world.pass_time(event, minutes=-30)  # the first of the two
    await world.run_jobs()
    assert world.told(event, REMINDER) == [[creator]]
    event = await world.get(owner, event)
    event = await world.change(owner, event, reminders=e.ReminderSchedule(minutes_before=[30]))
    event = await world.change(owner, event, reminders=e.ReminderSchedule(minutes_before=[60, 30]))
    # Away and back again.
    away = await world.change(owner, event, start_time=ahead(days=9))
    await world.change(owner, away, start_time=event.start_time)
    await world.run_jobs()
    assert world.told(event, REMINDER) == [[creator]]
    assert len(await world.reminders(event)) == 1


async def test_a_cancelled_event_reminds_nobody_and_does_not_start(world):
    event, (owner, *_) = await due(world, start_action=CALL)
    await world.cancel(owner, event)
    assert await world.reminders(event) == [] and await world.waiting(event, "start") == []
    await world.pass_time(event, days=1)
    await world.run_jobs()
    assert world.told(event, REMINDER) == [] and world.calls.about(event.event_id) == []
    assert (await world.get(owner, event)).status == e.EVENT_STATUS_CANCELLED


@pytest.mark.parametrize("change", ["cancel", "move", "remove"])
async def test_a_change_while_a_reminder_is_being_prepared_stops_it(world, change):
    """The job already runs and has asked Group when the change is committed."""
    event, (owner, *_) = await due(world)
    event = await world.get(owner, event)

    async def meanwhile() -> None:
        if change == "cancel":
            task = world.cancel(owner, event)
        elif change == "move":
            task = world.change(owner, event, start_time=ahead(days=7))
        else:
            task = world.change(owner, event, reminders=e.ReminderSchedule())
        changes.append(asyncio.create_task(task))
        await asyncio.sleep(0.3)  # the change now holds the event and waits for the job, which has to give way

    changes: list[asyncio.Task] = []
    world.group.meanwhile = meanwhile
    await world.run_jobs()
    await changes[0]
    await world.retry_now(event)
    await world.run_jobs()
    assert world.told(event, REMINDER) == []
    assert len(await world.reminders(event)) == (1 if change == "move" else 0)


async def test_a_change_waits_for_a_reminder_that_is_being_sent(world):
    """Not the old reminder after the change, but before it: the change is committed only afterwards."""
    event, (owner, creator, _) = await due(world)
    world.notification.gate = asyncio.Event()
    sending = asyncio.create_task(world.run_jobs())
    async with asyncio.timeout(10):
        while not world.notification.asked:
            await asyncio.sleep(0.02)
    cancelling = asyncio.create_task(world.cancel(owner, event))
    await asyncio.sleep(0.3)
    assert not cancelling.done()
    assert (await world.get(owner, event)).status == e.EVENT_STATUS_SCHEDULED
    world.notification.gate.set()
    assert (await cancelling).status == e.EVENT_STATUS_CANCELLED
    await sending
    assert world.told(event, REMINDER) == [[creator]]


async def test_simultaneous_moves_leave_the_reminders_of_the_winner(world):
    group_id, (owner, creator, _) = world.new_group()
    event = await world.create(creator, group_id, reminder_minutes_before=[60])
    await asyncio.gather(*(world.change((owner, creator)[i % 2], event, start_time=ahead(days=3 + i)) for i in range(6)),
                         return_exceptions=True)
    start = (await world.get(owner, event)).start_time.ToDatetime(tzinfo=dt.timezone.utc)
    assert await world.reminders(event) == [start - dt.timedelta(minutes=60)]
    assert [job.due_time for job in await world.waiting(event, "start")] == [start]


async def test_the_start_and_a_move_at_the_same_moment(world):
    """The event either starts or moves, never both."""
    for _ in range(4):
        event, (owner, *_) = await begun(world)
        event = await world.get(owner, event)
        moved, _ = await asyncio.gather(world.change(owner, event, start_time=ahead(days=3)), world.run_jobs(),
                                        return_exceptions=True)
        await world.retry_now(event)
        await world.run_jobs()
        now = await world.get(owner, event)
        started = now.status == e.EVENT_STATUS_STARTED
        assert started == isinstance(moved, Exception)
        assert len(world.told(event, STARTED)) == int(started) and now.version == 2


async def test_a_message_about_a_change_is_repeated_until_accepted_or_expired(world):
    group_id, (owner, creator, _) = world.new_group()
    event, late = await world.create(creator, group_id), await world.create(creator, group_id)
    world.notification.down = True
    await world.change(owner, event, start_time=ahead(days=4))
    await world.cancel(owner, late)
    await world.run_jobs()
    await world.pass_time(late, hours=25)
    world.notification.down = False
    for one in (event, late):
        await world.retry_now(one)
    await world.run_jobs()
    assert world.told(event, CHANGED) == [[creator]] and world.told(late, CHANGED) == []
    assert await world.waiting(late, "notify") == []


async def test_if_its_messages_cannot_be_stored_the_change_does_not_happen(world, monkeypatch, fails):
    group_id, (owner, creator, _) = world.new_group()
    event = await world.create(creator, group_id, reminder_minutes_before=[60])
    before = await world.waiting(event, "remind")

    async def broken(*args, **kwargs):
        raise RuntimeError("synthetic")

    monkeypatch.setattr("event_svc.outbound.changed", broken)
    for action in (world.cancel(owner, event), world.change(owner, event, start_time=ahead(days=4))):
        with fails("INTERNAL"):
            await action
    assert await world.get(owner, event) == event and await world.waiting(event, "remind") == before


# --- Starting an event by hand ------------------------------------------------------------------------

async def test_a_trigger_notifies_the_members_instead_of_the_start(world):
    group_id, (owner, creator, member) = world.new_group()
    event = await world.create(creator, group_id, reminder_minutes_before=[60])
    assert await world.trigger(owner, event, e.START_ACTION_NOTIFY) == ""
    await world.run_jobs()
    assert world.told(event, STARTED) == [sorted([creator, member])]
    assert await world.reminders(event) == [] and await world.waiting(event, "start") == []
    now = await world.get(owner, event)
    assert (now.status, now.version) == (e.EVENT_STATUS_STARTED, 2)


async def test_a_triggered_call_rings_in_the_name_of_who_did_it(world):
    group_id, (owner, creator, _) = world.new_group()
    event, key = await world.create(creator, group_id), str(uuid.uuid4())
    call_id = await world.trigger(owner, event, CALL, key)
    assert call_id and await world.trigger(owner, event, CALL, key) == call_id
    await world.run_jobs()
    (request,) = world.calls.about(event.event_id)
    assert request.account_id == owner and len(world.calls.asked) == 1
    assert world.told(event, STARTED) == [[creator]], "the creator hears that the owner did it"
    assert await world.trigger(creator, event, CALL) not in ("", call_id), "another trigger is another call"
    await world.run_jobs()
    assert world.told(event, STARTED) == [[creator]]


async def test_simultaneous_repeats_of_a_trigger_start_one_call(world):
    group_id, (owner, creator, _) = world.new_group()
    event, key = await world.create(creator, group_id), str(uuid.uuid4())
    ids = await asyncio.gather(*(world.trigger(owner, event, CALL, key) for _ in range(5)), world.run_jobs())
    assert len(set(ids[:5])) == 1 and ids[0]
    await world.run_jobs()
    assert len(world.calls.about(event.event_id)) == 1 and world.told(event, STARTED) == [[creator]]


async def test_a_trigger_that_call_does_not_answer_is_repeated(world):
    group_id, (owner, *_) = world.new_group()
    event, key = await world.create(owner, group_id), str(uuid.uuid4())
    world.calls.mute = True
    assert await world.trigger(owner, event, CALL, key) == ""
    world.calls.mute = False
    await world.run_jobs()
    assert len({r.trigger_id for r in world.calls.asked}) == 1
    assert await world.trigger(owner, event, CALL, key) == next(iter(world.calls.calls.values()))[0]


async def test_who_may_trigger_and_when(world, fails):
    group_id, (owner, creator, member) = world.new_group()
    event = await world.create(creator, group_id)
    with fails("PERMISSION_DENIED"):
        await world.trigger(member, event, CALL)
    with fails("INVALID_ARGUMENT"):
        await world.trigger(owner, event, 0)
    group = world.group.groups[group_id]
    group.disabled = {a.ACTION_CALL_START}
    with fails("FAILED_PRECONDITION", "FEATURE_DISABLED"):
        await world.trigger(owner, event, CALL)
    group.status = g.GROUP_STATUS_RESTRICTED
    with fails("FAILED_PRECONDITION", "GROUP_NOT_ACTIVE"):
        await world.trigger(owner, event, e.START_ACTION_NOTIFY)
    group.status, world.group.down = g.GROUP_STATUS_ACTIVE, True
    with fails("UNAVAILABLE"):
        await world.trigger(owner, event, e.START_ACTION_NOTIFY)
    world.group.down = False
    await world.cancel(owner, event)
    with fails("FAILED_PRECONDITION", "EVENT_NOT_OPEN"):
        await world.trigger(owner, event, e.START_ACTION_NOTIFY)
    assert world.calls.asked == []


async def test_after_the_start_the_time_and_the_start_action_are_fixed(world, fails):
    group_id, (owner, member, _) = world.new_group()
    event = await world.create(owner, group_id)
    await world.trigger(owner, event, e.START_ACTION_NOTIFY)
    event = await world.get(owner, event)
    for values in ({"start_time": stamp(ahead(days=5))}, {"start_action": CALL},
                   {"reminders": e.ReminderSchedule(minutes_before=[5])}):
        with fails("FAILED_PRECONDITION", "EVENT_NOT_OPEN"):
            await world.change(owner, event, **values)
    assert (await world.change(owner, event, place=e.Place(name="Park"))).place.name == "Park"
    await world.answer(member, event, "YES")


def test_a_job_gives_way_before_the_database_sees_a_deadlock():
    assert schedule.LOCK_TIMEOUT == "500ms"  # PostgreSQL looks for deadlocks after one second
