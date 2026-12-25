"""What people do across services, with the real seven of them and the approved five seconds."""
from __future__ import annotations

import asyncio
import datetime as dt
import time
import uuid

from conftest import LIMIT

from circleup.call.v1 import call_pb2 as c
from circleup.event.v1 import event_pb2 as e
from circleup.group.v1 import group_pb2 as g
from circleup.identity.v1 import identity_pb2 as i

CALL = {"start_action": e.START_ACTION_CALL, "call_kind": c.CALL_KIND_AUDIO}


async def test_an_event_reminds_those_who_come_then_rings_everybody_into_one_call(life):
    group_id, [ann, ben, cem] = await life.new_group()
    event = await life.event.create(ann, group_id, reminder_minutes_before=[60], **CALL)
    await life.event.answer(ben, event, "YES")
    await life.event.answer(cem, event, "NO")
    await life.deliver()
    assert [life.phone(p) for p in (ann, ben, cem)] == [[], [], []]

    await life.event.pass_time(event, days=2, minutes=-30)  # half an hour before the start
    await life.deliver()
    assert [life.phone(p) for p in (ann, ben, cem)] == [["EVENT_REMINDER"], ["EVENT_REMINDER"], []]

    await life.event.pass_time(event, minutes=31)
    await life.deliver()
    assert [life.phone(p)[-1:] for p in (ann, ben, cem)] == [["INCOMING_CALL"]] * 3
    data = life.notification.push.to(f"token-{cem}")[0].data
    assert (data["event_id"], data["group_id"], data["call_kind"]) == (event.event_id, group_id, "AUDIO")

    ringing = await life.call.ask(cem, "GetCall", c.GetCallRequest(group_id=group_id, call_id=data["call_id"]))
    joined = await life.call.admit(cem, ringing.call)
    assert joined.join_with_media_off and joined.call.status == c.CALL_STATUS_ACTIVE
    life.call.livekit.connect(joined.access_token)
    assert life.call.livekit.people(data["call_id"]) == {cem}
    # Everything once more, as after a restart: nobody is told twice.
    before = {p: life.phone(p) for p in (ann, ben, cem)}
    await life.deliver_retries()
    assert {p: life.phone(p) for p in before} == before


async def test_a_removed_member_loses_everything_at_once_but_can_still_settle(life, refuses, fails):
    group_id, [ann, ben, cem] = await life.new_group()
    trip = life.trip
    await life.expense.spend(ann, group_id, 30_000, [ann, ben, cem])
    event = await life.event.create(ann, group_id)
    await life.event.answer(ben, event, "YES")
    position, anns = await trip.share_position(ben, group_id), await trip.share_position(ann, group_id)
    call = await life.start_call(ann, group_id, ben)
    ben_watches, ann_watches = await trip.watch(ben, group_id, anns), await trip.watch(ann, group_id, position)

    await trip.remove(ann, group_id, ben)
    committed = time.monotonic()
    out, (view, _, reason), told, over = await asyncio.gather(
        life.out_of_call(call.call_id, ben), trip.refused(ben_watches), trip.told_of_end(ann_watches, position),
        trip.sharing_ends(position))
    print(f"removed member: call {out - committed:.2f} s, map {view - committed:.2f} s, others told {told - committed:.2f} s")
    assert reason == "NOT_A_MEMBER" and max(out, view, told, over) - committed < LIMIT
    ann_watches.cancel()

    await refuses(ben, group_id, "PERMISSION_DENIED", "NOT_A_MEMBER")  # location and photos
    for attempt in (lambda: life.event.get(ben, event), lambda: life.event.answer(ben, event, "NO"),
                    lambda: life.call.view(ben, call), lambda: life.call.admit(ben, call),
                    lambda: life.expense.spend(ben, group_id, 100, [ann, ben]),
                    lambda: life.expense.balances(ben, group_id)):
        with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
            await attempt()
    assert life.call.livekit.people(call.call_id) == {ann}  # the others go on

    # A change of the event reaches those who are still there only.
    await life.event.answer(cem, event, "YES")
    later = event.start_time.ToDatetime(dt.UTC) + dt.timedelta(hours=1)
    await life.event.change(ann, event, title="Late dinner", start_time=later)
    await life.deliver()
    assert "EVENT_CHANGED" in life.phone(cem) and "EVENT_CHANGED" not in life.phone(ben)

    assert await life.expense.owed(ben, group_id) == {ann: -10_000}
    await life.expense.settle(group_id, ben, ann, 10_000)
    assert await life.expense.owed(ben, group_id) == {}
    assert await life.expense.books(group_id) == {ann: 10_000, cem: -10_000}


async def test_messages_and_calls_wait_for_a_service_that_is_down_and_arrive_once(life):
    group_id, [ann, ben, cem] = await life.new_group()
    event = await life.event.create(ann, group_id, **CALL)
    await life.event.answer(ben, event, "YES")

    life.notification_service.down = True
    await life.event.change(ann, event, start_time=event.start_time.ToDatetime(dt.UTC) + dt.timedelta(hours=1))
    await life.deliver()
    assert life.phone(ben) == []
    life.notification_service.down = False
    for _ in range(2):
        await life.deliver_retries()
    assert life.phone(ben) == ["EVENT_CHANGED"] and await life.list_of(ben) == ["EVENT_CHANGED"]

    life.call_service.down = True
    await life.event.pass_time(event, days=2, hours=1, minutes=1)
    await life.deliver()
    assert "INCOMING_CALL" not in life.phone(cem)
    life.call_service.down, life.notification_service.down = False, True
    await life.deliver_retries()  # Call rings now, but Notification does not hear it
    assert "INCOMING_CALL" not in life.phone(cem)
    life.notification_service.down = False
    for _ in range(2):
        await life.deliver_retries()
    assert [life.phone(p).count("INCOMING_CALL") for p in (ann, ben, cem)] == [1, 1, 1]
    assert len((await life.call.ask(ann, "ListCalls", c.ListCallsRequest(group_id=group_id))).calls) == 1


async def test_a_suspended_group_stops_everything_but_debts(life, refuses, fails):
    group_id, [ann, ben, _] = await life.new_group()
    administrator = life.trip.people.new(platform=True)
    await life.expense.spend(ann, group_id, 200, [ann, ben])
    event = await life.event.create(ann, group_id, **CALL)
    call = await life.start_call(ann, group_id, ben)
    await life.trip.group(administrator, "SuspendGroup", g.SuspendGroupRequest(group_id=group_id, reason="spam"))
    committed = time.monotonic()
    out = await asyncio.gather(*(life.out_of_call(call.call_id, person) for person in (ann, ben)))
    print(f"suspended group: call {max(out) - committed:.2f} s")
    assert max(out) - committed < LIMIT
    await refuses(ben, group_id, "FAILED_PRECONDITION", "GROUP_NOT_ACTIVE")
    for attempt in (lambda: life.event.get(ben, event), lambda: life.call.start(ben, group_id),
                    lambda: life.expense.spend(ben, group_id, 100, [ann, ben])):
        with fails("FAILED_PRECONDITION", "GROUP_NOT_ACTIVE"):
            await attempt()
    # The start of its event calls and tells nobody.
    already = {p: life.phone(p) for p in (ann, ben)}
    await life.event.pass_time(event, days=2, minutes=1)
    await life.deliver_retries()
    assert {p: [k for k in life.phone(p)[len(already[p]):] if k != "CALL_ENDED"] for p in already} == {ann: [], ben: []}
    await life.expense.settle(group_id, ben, ann, 100)
    assert await life.expense.books(group_id) == {}


async def test_switching_calls_off_ends_the_call_and_events_notify_instead(life, fails):
    organization = str(uuid.uuid4())
    group_id, [ann, ben, _] = await life.new_group(3, organization)
    administrator = life.trip.people.new({organization: i.ORGANIZATION_ROLE_ADMIN})
    event = await life.event.create(ann, group_id, **CALL)
    call = await life.start_call(ann, group_id, ben)
    where = {"scope": g.RULE_SCOPE_ORGANIZATION, "scope_id": organization}
    before = (await life.trip.group(administrator, "GetActiveRules", g.GetActiveRulesRequest(**where))).active.revision
    await life.trip.group(administrator, "CreateRuleRevision", g.CreateRuleRevisionRequest(
        **where, rules=g.RuleSet(calls_enabled=False), expected_revision=before, reason="exams"))
    committed = time.monotonic()
    out = await asyncio.gather(*(life.out_of_call(call.call_id, person) for person in (ann, ben)))
    print(f"calls switched off: {max(out) - committed:.2f} s")
    assert max(out) - committed < LIMIT
    with fails("FAILED_PRECONDITION", "FEATURE_DISABLED"):
        await life.call.start(ann, group_id)
    await life.event.pass_time(event, days=2, minutes=1)
    await life.deliver()
    assert "EVENT_STARTED" in life.phone(ben)
    photo = await life.trip.media.share(ben, group_id)
    assert await life.trip.media.album(ann, group_id) == [photo.photo_id]


async def test_nobody_stays_in_a_call_while_accounts_cannot_be_checked(life, fails):
    group_id, [ann, ben, _] = await life.new_group()
    event = await life.event.create(ann, group_id)
    call = await life.start_call(ann, group_id, ben)
    life.trip.people.down = True
    failed = time.monotonic()
    out = await asyncio.gather(*(life.out_of_call(call.call_id, person) for person in (ann, ben)))
    print(f"accounts unknown: call {max(out) - failed:.2f} s")
    assert max(out) - failed < LIMIT
    for attempt in (lambda: life.call.start(ann, group_id), lambda: life.event.get(ann, event),
                    lambda: life.expense.spend(ann, group_id, 100, [ann, ben])):
        with fails("UNAVAILABLE"):
            await attempt()
    life.trip.people.down = False
    assert life.call.livekit.people(call.call_id) == set()  # nothing is revived
    await life.start_call(ann, group_id, ben)


async def test_a_suspended_account_is_out_of_its_call(life, fails):
    group_id, [ann, ben, cem] = await life.new_group()
    call = await life.start_call(ann, group_id, ben, cem)
    life.trip.people.suspended.add(ben)
    committed = time.monotonic()
    assert await life.out_of_call(call.call_id, ben) - committed < LIMIT
    assert life.call.livekit.people(call.call_id) == {ann, cem}
    with fails("PERMISSION_DENIED", "ACCOUNT_NOT_ACTIVE"):
        await life.call.admit(ben, call)
