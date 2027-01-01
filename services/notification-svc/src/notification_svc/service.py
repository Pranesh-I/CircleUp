"""NotificationService RPC handlers. The contract is proto/circleup/notification/v1/notification.proto.

A request is stored before it is answered; delivering it is the work of the timed jobs in work.py.
"""
from __future__ import annotations

import datetime as dt
import re
from collections.abc import Mapping
from contextlib import aclosing

from google.protobuf.timestamp_pb2 import Timestamp

from circleup.notification.v1 import notification_pb2 as m
from circleup.notification.v1 import notification_pb2_grpc
from circleup_grpc import FailedPrecondition, InvalidArgument, NotFound, Unavailable, current_actor

from . import paging, store, texts
from .app import Dependencies
from .models import Channel, Notification

#: Enough for every member of a group, and a bound on one transaction.
MAXIMUM_ACCOUNTS = 500
MAXIMUM_TOKEN = 4096
EMAIL = re.compile(r"[^@\s]{1,64}@[^@\s]{1,255}")
PHONE = re.compile(r"\+[1-9][0-9]{6,14}")
_KIND, _PLATFORM = "NOTIFICATION_KIND_", "DEVICE_PLATFORM_"


class NotificationService(notification_pb2_grpc.NotificationServiceServicer):
    def __init__(self, dependencies: Dependencies | None) -> None:
        #: None only in a server without a lifespan, which can say what it offers but not do it.
        self._deps: Dependencies = dependencies  # type: ignore[assignment]

    # --- From other services ----------------------------------------------------------------------------

    async def SendNotification(self, request, context):
        kind, data, expire_time = _kind(request.kind), _data(request.data), _expiry(request)
        if kind not in texts.NOTICES:
            raise InvalidArgument("This kind goes to an address, not to an account")
        accounts = {str(store.parse_id(a) or "") for a in request.account_ids}
        if not accounts or "" in accounts or len(accounts) > MAXIMUM_ACCOUNTS:
            raise InvalidArgument(f"account_ids must name 1 to {MAXIMUM_ACCOUNTS} accounts")
        group_id = store.parse_id(request.group_id)
        if request.group_id and group_id is None:
            raise InvalidArgument("group_id is not valid")
        deduplication_id = _deduplication_id(request)
        if expire_time and expire_time <= store.now():
            return m.SendNotificationResponse()  # too late: nothing to store, and nothing for the caller to repeat
        preview = {name: data.pop(name) for name in texts.PREVIEWS.get(kind, ()) if name in data}
        async with self._deps.sessions.begin() as session:
            await store.accept(session, deduplication_id, accounts, kind, data, group_id, expire_time, preview)
        # The same for a repeat, which stored nothing further.
        return m.SendNotificationResponse(accepted_count=len(accounts))

    async def SendDirectMessage(self, request, context):
        kind, data, expire_time = _kind(request.kind), _data(request.data), _expiry(request)
        if kind not in texts.DIRECT:
            raise InvalidArgument("This kind goes to an account, not to an address")
        channel, address, form = ((Channel.EMAIL, request.email, EMAIL) if request.WhichOneof("recipient") == "email"
                                  else (Channel.SMS, request.phone, PHONE))
        if not form.fullmatch(address) or not address.isprintable():
            raise InvalidArgument("The recipient's address is not valid")
        needed = texts.DIRECT[kind][2]
        if not all(data.get(name) for name in needed):
            raise InvalidArgument("The data for this kind is incomplete")
        deduplication_id = _deduplication_id(request)
        if expire_time and expire_time <= store.now():
            return m.SendDirectMessageResponse()
        if self._deps.providers.of(channel) is None:
            # Not accepted: an invitation or code that cannot be sent must not look as if it was. The caller repeats it.
            raise Unavailable("Messages cannot be sent at the moment")
        async with self._deps.sessions.begin() as session:
            await store.accept_message(session, deduplication_id, kind, channel, address,
                                       {name: data[name] for name in needed}, expire_time)
        return m.SendDirectMessageResponse()

    # --- The in-app list --------------------------------------------------------------------------------

    async def WatchNotifications(self, request, context):
        async with aclosing(self._deps.live.watch(current_actor().account_id)) as found:
            async for notification in found:
                yield m.WatchNotificationsResponse(notification=_notification(notification))

    async def ListNotifications(self, request, context):
        account_id, (size, after) = current_actor().account_id, paging.read(request.page_size, request.page_token)
        async with self._deps.sessions() as session:
            found = await store.page(session, account_id, after, size + 1, unread_only=request.unread_only)
            unread = await store.unread_count(session, account_id)
        more, found = len(found) > size, found[:size]
        reply = m.ListNotificationsResponse(notifications=map(_notification, found), unread_count=unread)
        if more and found[-1].deliver_time:
            reply.next_page_token = paging.token((found[-1].deliver_time, found[-1].notification_id))
        return reply

    async def MarkNotificationRead(self, request, context):
        account_id, notification_id = current_actor().account_id, store.parse_id(request.notification_id)
        async with self._deps.sessions.begin() as session:
            if notification_id is None or not await store.mark_read(session, account_id, notification_id):
                raise NotFound("No such notification")
        return m.MarkNotificationReadResponse()

    async def MarkAllNotificationsRead(self, request, context):
        account_id = current_actor().account_id
        async with self._deps.sessions.begin() as session:
            await store.mark_read(session, account_id)
        return m.MarkAllNotificationsReadResponse()

    # --- Preferences and devices ------------------------------------------------------------------------

    async def GetPreferences(self, request, context):
        account_id = current_actor().account_id
        async with self._deps.sessions() as session:
            return m.GetPreferencesResponse(preferences=_preferences(await store.choice(session, account_id)))

    async def UpdatePreferences(self, request, context):
        account_id = current_actor().account_id
        if not request.HasField("preferences"):
            raise InvalidArgument("preferences is required")
        new = request.preferences
        choice = store.Choice(new.push_enabled, new.email_enabled, new.sms_enabled, frozenset(map(_kind, new.muted_kinds)),
                              new.hide_previews)
        async with self._deps.sessions.begin() as session:
            await store.choose(session, account_id, choice)
            saved = await store.choice(session, account_id)
        return m.UpdatePreferencesResponse(preferences=_preferences(saved))

    async def SetGroupMute(self, request, context):
        """Needs no permission from Group: it changes only what the caller hears."""
        account_id, group_id = current_actor().account_id, store.parse_id(request.group_id)
        if group_id is None:
            raise InvalidArgument("group_id is not valid")
        async with self._deps.sessions.begin() as session:
            if not await store.mute_group(session, account_id, group_id, request.muted):
                raise FailedPrecondition("Too many groups are muted")
            saved = await store.choice(session, account_id)
        return m.SetGroupMuteResponse(preferences=_preferences(saved))

    async def RegisterDevice(self, request, context):
        account_id = current_actor().account_id
        if request.platform not in (m.DEVICE_PLATFORM_ANDROID, m.DEVICE_PLATFORM_IOS, m.DEVICE_PLATFORM_WEB):
            raise InvalidArgument("platform is required")
        if not 1 <= len(request.push_token) <= MAXIMUM_TOKEN or not request.push_token.isprintable():
            raise InvalidArgument("push_token is not valid")
        platform = m.DevicePlatform.Name(request.platform).removeprefix(_PLATFORM)
        async with self._deps.sessions.begin() as session:
            device_id = await store.register_device(session, account_id, platform, request.push_token)
        return m.RegisterDeviceResponse(device_id=str(device_id))

    async def UnregisterDevice(self, request, context):
        """Signing out must always work, so a device that is already gone is no error."""
        account_id, device_id = current_actor().account_id, store.parse_id(request.device_id)
        if device_id:
            async with self._deps.sessions.begin() as session:
                await store.unregister_device(session, account_id, device_id)
        return m.UnregisterDeviceResponse()


def _kind(value: int) -> str:
    if value == m.NOTIFICATION_KIND_UNSPECIFIED or value not in m.NotificationKind.values():
        raise InvalidArgument("The kind of notification is not known")
    return m.NotificationKind.Name(value).removeprefix(_KIND)


def _deduplication_id(request) -> str:
    if not 1 <= len(request.deduplication_id) <= 200 or not request.deduplication_id.isprintable():
        raise InvalidArgument("deduplication_id must be 1 to 200 printable characters")
    return request.deduplication_id


def _data(data: Mapping[str, str]) -> dict[str, str]:
    if len(data) > 20 or any(len(k) > 64 or len(v) > 500 or "\x00" in k + v for k, v in data.items()):
        raise InvalidArgument("data has too many or too long entries")
    return dict(data)


def _expiry(request) -> dt.datetime | None:
    if not request.HasField("expire_time"):
        return None
    try:
        return request.expire_time.ToDatetime(tzinfo=dt.timezone.utc)
    except (ValueError, OverflowError):
        raise InvalidArgument("expire_time is not valid") from None


def _notification(notification: Notification) -> m.Notification:
    title, body = texts.NOTICES[notification.kind]
    created = Timestamp()
    created.FromDatetime(notification.create_time)
    return m.Notification(notification_id=str(notification.notification_id), kind=_KIND + notification.kind, title=title,
                          body=body, data=notification.data, read=notification.read, create_time=created)


def _preferences(choice: store.Choice) -> m.Preferences:
    return m.Preferences(push_enabled=choice.push, email_enabled=choice.email, sms_enabled=choice.sms,
                         muted_kinds=[_KIND + kind for kind in sorted(choice.muted)], hide_previews=choice.hide_previews,
                         muted_group_ids=sorted(choice.muted_groups))
