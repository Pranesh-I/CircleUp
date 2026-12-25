"""Notification accepts exactly what the real Event service sends: Event's own code makes the requests (CU-107)."""
from __future__ import annotations

import datetime as dt
import uuid

import pytest

from circleup.notification.v1 import notification_pb2 as m
from circleup_events import Job
from event_svc.outbound import NOTIFY, Outbound


@pytest.mark.parametrize(("kind", "extra"), [
    ("EVENT_REMINDER", {}), ("EVENT_STARTED", {}),
    ("EVENT_CHANGED", {"change": "CHANGED"}), ("EVENT_CHANGED", {"change": "CANCELLED"}),
])
async def test_a_notification_from_event_arrives_once_and_only_at_members(world, kind, extra):
    group_id, event_id, name = str(uuid.uuid4()), str(uuid.uuid4()), f"NOTIFICATION_KIND_{kind}"
    member, former = world.new_account(group_id), world.new_account()
    _, token = await world.register(member)
    now = dt.datetime.now(dt.timezone.utc)
    # The payload as event_svc.outbound.notify() stores it.
    job = Job(str(uuid.uuid4()), NOTIFY, f"{event_id}:changed:2", now, {
        "kind": name, "group_id": group_id, "accounts": sorted([member, former]),
        "expire_time": (now + dt.timedelta(hours=1)).isoformat(), "data": {"event_id": event_id} | extra}, 0)
    outbound = Outbound(world.event_channel, world.event_channel)
    for _ in range(2):  # Event did not hear the first answer
        await outbound.handlers()[NOTIFY](None, job)
    await world.run_jobs()

    (listed,) = await world.listed(member)
    assert listed.kind == m.NotificationKind.Value(name) and listed.title and listed.body
    assert dict(listed.data) == {"group_id": group_id, "event_id": event_id} | extra
    assert len(world.push.to(token)) == 1 and world.push.sent[0].expire_time == now + dt.timedelta(hours=1)
    assert await world.listed(former) == []
