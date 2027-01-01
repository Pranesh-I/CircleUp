"""What an account sees and chooses: the list, the live stream, preferences and devices (CU-091, CU-092)."""
from __future__ import annotations

import asyncio
import uuid

import pytest
from conftest import soon
from sqlalchemy import select

from circleup.notification.v1 import notification_pb2 as m
from circleup_grpc.context import actor_var
from circleup_grpc.testing import signed_actor
from notification_svc import live
from notification_svc.models import Device
from notification_svc.store import MAXIMUM_DEVICES


async def test_pages_unread_and_marking_as_read(world, fails):
    account, other = world.new_account(), world.new_account()
    for n in range(5):
        await world.notify(account, data={"n": str(n)})
        await world.run_jobs()
    await world.notify(other)
    await world.run_jobs()
    seen, token = [], ""
    while True:
        reply = await world.call(account, "ListNotifications", m.ListNotificationsRequest(page_size=2, page_token=token))
        assert reply.unread_count == 5 and len(reply.notifications) <= 2
        seen += reply.notifications
        if not (token := reply.next_page_token):
            break
    assert [n.data["n"] for n in seen] == ["4", "3", "2", "1", "0"]

    read = m.MarkNotificationReadRequest(notification_id=seen[0].notification_id)
    for _ in range(2):
        await world.call(account, "MarkNotificationRead", read)
    assert [n.data["n"] for n in await world.listed(account, unread_only=True)] == ["3", "2", "1", "0"]
    unknown = [m.MarkNotificationReadRequest(notification_id=n) for n in (str(uuid.uuid4()), "x")]
    for wrong in (read, *unknown):
        with fails("NOT_FOUND"):
            await world.call(other, "MarkNotificationRead", wrong)
    await world.call(account, "MarkAllNotificationsRead", m.MarkAllNotificationsReadRequest())
    assert await world.listed(account, unread_only=True) == [] and all(n.read for n in await world.listed(account))
    assert len(await world.listed(other, unread_only=True)) == 1
    with fails("INVALID_ARGUMENT"):
        await world.listed(account, page_token="x")


async def test_every_method_needs_an_account(world, fails):
    for method, request in {
        "ListNotifications": m.ListNotificationsRequest(), "MarkAllNotificationsRead": m.MarkAllNotificationsReadRequest(),
        "MarkNotificationRead": m.MarkNotificationReadRequest(), "GetPreferences": m.GetPreferencesRequest(),
        "UpdatePreferences": m.UpdatePreferencesRequest(), "RegisterDevice": m.RegisterDeviceRequest(),
        "UnregisterDevice": m.UnregisterDeviceRequest(),
    }.items():
        with fails("UNAUTHENTICATED"):
            await world.call(None, method, request)


async def test_preferences(world, fails):
    account = world.new_account()
    default = (await world.call(account, "GetPreferences", m.GetPreferencesRequest())).preferences
    assert default == m.Preferences(push_enabled=True)  # decided on 24 December 2026
    chosen = await world.prefer(account, push=False, email=True, hide=True, muted=[
        m.NOTIFICATION_KIND_EVENT_CREATED, m.NOTIFICATION_KIND_CALL_ENDED, m.NOTIFICATION_KIND_EVENT_CREATED])
    assert (chosen.push_enabled, chosen.email_enabled, chosen.sms_enabled) == (False, True, False)
    assert chosen.hide_previews
    assert set(chosen.muted_kinds) == {m.NOTIFICATION_KIND_CALL_ENDED, m.NOTIFICATION_KIND_EVENT_CREATED}
    assert (await world.call(account, "GetPreferences", m.GetPreferencesRequest())).preferences == chosen
    for request in (m.UpdatePreferencesRequest(), m.UpdatePreferencesRequest(preferences=m.Preferences(muted_kinds=[0])),
                    m.UpdatePreferencesRequest(preferences=m.Preferences(muted_kinds=[99]))):
        with fails("INVALID_ARGUMENT"):
            await world.call(account, "UpdatePreferences", request)
    await asyncio.gather(*(world.prefer(account, sms=bool(n % 2)) for n in range(6)))


async def test_groups_are_muted_one_by_one_and_apart_from_the_rest(world, fails):
    account, groups = world.new_account(), sorted(str(uuid.uuid4()) for _ in range(6))
    assert list((await world.mute(account, groups[0])).muted_group_ids) == [groups[0]]
    await asyncio.gather(*(world.mute(account, group.upper()) for group in groups))  # several devices at once
    changed = await world.prefer(account, email=True)  # an app that does not know of muted groups
    assert list(changed.muted_group_ids) == groups and changed.email_enabled and changed.push_enabled
    for _ in range(2):
        left = await world.mute(account, groups[0], False)
    assert list(left.muted_group_ids) == groups[1:] and left.email_enabled
    assert (await world.call(account, "GetPreferences", m.GetPreferencesRequest())).preferences == left
    assert not (await world.call(world.new_account(), "GetPreferences", m.GetPreferencesRequest())).preferences.muted_group_ids
    with fails("INVALID_ARGUMENT"):
        await world.mute(account, "x")
    with fails("UNAUTHENTICATED"):
        await world.call(None, "SetGroupMute", m.SetGroupMuteRequest(group_id=groups[0], muted=True))


async def test_devices(world, fails):
    account = world.new_account()
    device, token = await world.register(account)
    assert (await world.register(account, token, m.DEVICE_PLATFORM_IOS))[0] == device
    for values in ({"push_token": token}, {"platform": 9, "push_token": token}, {"platform": 1},
                   {"platform": 1, "push_token": "a\nb"}, {"platform": 1, "push_token": "x" * 4097}):
        with fails("INVALID_ARGUMENT"):
            await world.call(account, "RegisterDevice", m.RegisterDeviceRequest(**values))
    for device_id in (device, device, "x"):
        await world.call(account, "UnregisterDevice", m.UnregisterDeviceRequest(device_id=device_id))
    await world.notify(account)
    await world.run_jobs()
    assert not world.push.attempts

    tokens = [(await world.register(account))[1] for _ in range(MAXIMUM_DEVICES + 1)]
    async with world.sessions() as session:
        kept = set(await session.scalars(select(Device.push_token).where(Device.account_id == account)))
    assert kept == set(tokens[1:])


async def test_one_token_registered_by_two_people_at_once(world):
    one, two, token = world.new_account(), world.new_account(), f"token-{uuid.uuid4().hex}"
    await asyncio.gather(*(world.register(account, token) for account in (one, two) * 4))
    async with world.sessions() as session:
        assert len((await session.scalars(select(Device).where(Device.push_token == token))).all()) == 1


# --- Live -----------------------------------------------------------------------------------------------


class Stream:
    """An open WatchNotifications call."""

    def __init__(self, world, account_id: str) -> None:
        token = actor_var.set(signed_actor(world.pki, account_id))
        try:
            self.call = world.stubs["api-gateway"].WatchNotifications(m.WatchNotificationsRequest())
        finally:
            actor_var.reset(token)

    async def next(self, seconds: float = 5) -> m.Notification:
        return (await asyncio.wait_for(self.call.read(), seconds)).notification

    async def quiet(self, seconds: float = 2.5) -> bool:
        done, _ = await asyncio.wait([asyncio.ensure_future(self.call.read())], timeout=seconds)
        return not done


@pytest.fixture
def watch(world):
    streams = []

    def open_stream(account_id: str) -> Stream:
        streams.append(Stream(world, account_id))
        return streams[-1]

    yield open_stream
    for stream in streams:
        stream.call.cancel()


async def test_new_notifications_arrive_live_once_and_only_at_their_owner(world, watch):
    group_id = str(uuid.uuid4())
    account, other, former = world.new_account(group_id), world.new_account(group_id), world.new_account()
    streams = {a: watch(a) for a in (account, other, former)}
    second = watch(account)  # another tab
    await asyncio.sleep(1)
    await world.notify(account, former, group_id=group_id, data={"n": "1"}, expire_time=soon())
    await world.run_jobs()
    for stream in (streams[account], second):
        assert (await stream.next()).data["n"] == "1"
    await world.notify(account, data={"n": "2"})
    await world.run_jobs()
    assert await streams[account].next() == (await world.listed(account))[0]
    assert all(await asyncio.gather(*(s.quiet() for s in streams.values())))


async def test_a_client_that_reads_too_slowly_is_disconnected(world):
    """At the feed itself: gRPC would buffer many messages before the service notices."""
    account, feed = world.new_account(), live.LiveFeed(world.sessions)
    for _ in range(live.WAITING + 2):
        await world.notify(account)
    await asyncio.gather(*(world.run_jobs() for _ in range(4)))
    found = feed.watch(account)
    try:
        with pytest.raises(live.Unavailable):
            async with asyncio.timeout(10):
                for _ in range(live.WAITING + 2):
                    await anext(found)
    finally:
        await found.aclose()
        await feed.close()
