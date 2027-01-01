"""Delivery as timed jobs: first into the app's list, then over each channel that the person wants.

Everything is asked again right before each attempt, because hours can lie between them: is it still in time, is the
person still in the group, do they still want it, and which address is verified now?
"""
from __future__ import annotations

import asyncio
import datetime as dt
import logging
import uuid
from collections.abc import Mapping
from dataclasses import dataclass

from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from circleup_events import Job
from circleup_events.jobs import JobHandler

from . import store, texts
from .models import Channel, Delivery, DeliveryState, Device, DirectMessage, Notification, NotificationState, jobs
from .peers import GroupClient, IdentityClient, PeerUnavailable
from .providers import Outgoing, PermanentFailure, Provider, Providers, TemporaryFailure, UnknownAddress

log = logging.getLogger("notification_svc.work")

#: Together with the questions to other services this stays below the 20 seconds that a job has.
SEND_TIMEOUT = 8.0
#: Attempts after 5, 10, 20 seconds and so on, up to an hour apart.
FIRST_DELAY, LONGEST_DELAY = dt.timedelta(seconds=5), dt.timedelta(hours=1)
#: No attempt starts later than this after a message was accepted, even if it expires later or never.
RETRY_WINDOW = dt.timedelta(hours=24)


class _Ended(Exception):
    """No attempt is made, now or later."""

    def __init__(self, state: DeliveryState, category: str) -> None:
        super().__init__(category)
        self.state, self.category = state, category


@dataclass(frozen=True)
class Work:
    group: GroupClient
    identity: IdentityClient
    providers: Providers
    #: Where people open CircleUp. Without it, messages name no address.
    web: str = ""

    def handlers(self) -> Mapping[str, JobHandler]:
        return {store.FAN_OUT: self.fan_out, store.DELIVER: self.deliver, store.FORGET: self.forget}

    async def fan_out(self, session: AsyncSession, job: Job) -> None:
        """Put an accepted notification into the list and start its other deliveries. Repeated if Group does not answer."""
        notification = await session.get(Notification, uuid.UUID(job.payload["notification_id"]), with_for_update=True)
        if notification is None or notification.state != NotificationState.ACCEPTED:
            return
        allowed = _in_time(notification.expire_time) and await self._may_see(notification)
        if not _in_time(notification.expire_time):  # also if Group took too long
            notification.state, notification.preview = NotificationState.EXPIRED.value, None
            return
        if not allowed:
            notification.state, notification.preview = NotificationState.SKIPPED.value, None
            return
        choice, to_phones = await store.choice(session, notification.account_id), False
        if notification.kind == "INCOMING_CALL" and choice.silences(notification.kind, notification.group_id):
            # Not in the list either: an open app would ring for it.
            notification.state, notification.preview = NotificationState.SKIPPED.value, None
            return
        for channel in Channel:
            if not choice.wants(channel, notification.kind, notification.group_id):
                continue
            if channel is Channel.PUSH:
                for device in await store.devices(session, notification.account_id):
                    to_phones = True
                    await store.start_delivery(session, Delivery(
                        notification_id=notification.notification_id, channel=channel.value, device_id=device.device_id))
            elif notification.kind not in texts.APP_ONLY:
                await store.start_delivery(session, Delivery(
                    notification_id=notification.notification_id, channel=channel.value))
        if not to_phones:
            notification.preview = None
        # Last, so that hardly any time passes until the commit makes it visible.
        notification.state, notification.deliver_time = NotificationState.DELIVERED.value, store.now()

    async def deliver(self, session: AsyncSession, job: Job) -> None:
        """One attempt. Its result, and the time of the next one, commit together."""
        delivery = await session.get(Delivery, uuid.UUID(job.payload["delivery_id"]), with_for_update=True)
        if delivery is None or delivery.state != DeliveryState.PENDING:
            return
        source = await self._source(session, delivery)
        last = source.create_time + RETRY_WINDOW
        limit = min(source.expire_time or last, last)
        try:
            if not _in_time(limit):
                raise _Ended(DeliveryState.EXPIRED, "EXPIRED")
            outgoing = await self._prepare(session, delivery, source)
            provider = self.providers.of(delivery.channel)
            if provider is None:
                raise _Ended(DeliveryState.FAILED, "NO_PROVIDER")
            if not _in_time(limit):  # the questions took a while
                raise _Ended(DeliveryState.EXPIRED, "EXPIRED")
            delivery.provider_reference = (await self._send(provider, outgoing))[:200]
            _attempted(delivery)
            _end(delivery, source, DeliveryState.SENT, None)
        except _Ended as ended:
            _end(delivery, source, ended.state, ended.category)
        except PermanentFailure as failure:
            _attempted(delivery)
            if isinstance(failure, UnknownAddress) and delivery.device_id:
                await session.execute(delete(Device).where(Device.device_id == delivery.device_id)
                                      .execution_options(synchronize_session=False))
            _end(delivery, source, DeliveryState.FAILED, failure.category)
        except (TemporaryFailure, PeerUnavailable) as failure:
            _attempted(delivery)
            delivery.error = str(failure)
            due = store.now() + min(LONGEST_DELAY, FIRST_DELAY * 2 ** min(delivery.attempts - 1, 10))
            if due >= limit:
                _end(delivery, source, DeliveryState.EXPIRED, delivery.error)
            else:
                await store.schedule_attempt(session, delivery, due)
                log.warning("%s delivery %s failed %d times (%s); it is retried", delivery.channel, delivery.delivery_id,
                            delivery.attempts, delivery.error)
        if isinstance(source, Notification) and source.preview is not None and delivery.state != DeliveryState.PENDING:
            # A job of its own: it runs after this result is stored, so the last of several deliveries sees all the others.
            await jobs.schedule(session, store.FORGET, str(delivery.delivery_id), store.now(),
                                {"notification_id": str(source.notification_id)})

    async def forget(self, session: AsyncSession, job: Job) -> None:
        await store.forget_preview(session, uuid.UUID(job.payload["notification_id"]))

    async def _source(self, session: AsyncSession, delivery: Delivery) -> Notification | DirectMessage:
        found: Notification | DirectMessage | None
        if delivery.notification_id:
            found = await session.get(Notification, delivery.notification_id)
        else:
            found = await session.get(DirectMessage, delivery.message_id)
        assert found is not None  # noqa: S101 - a foreign key guarantees it
        return found

    async def _prepare(self, session: AsyncSession, delivery: Delivery, source: Notification | DirectMessage) -> Outgoing:
        """The message for this attempt, or the reason why there is none."""
        delivery_id = str(delivery.delivery_id)
        if isinstance(source, DirectMessage):
            assert source.address is not None and source.data is not None  # noqa: S101 - erased only when it ends
            title, body = texts.direct(source.kind, source.data, self.web)
            return Outgoing(delivery_id, source.address, title, body, expire_time=source.expire_time)
        if not await self._may_see(source):
            raise _Ended(DeliveryState.SKIPPED, "NOT_A_MEMBER")
        choice = await store.choice(session, source.account_id)
        if not choice.wants(delivery.channel, source.kind, source.group_id):
            raise _Ended(DeliveryState.SKIPPED, "SWITCHED_OFF")
        title, body = texts.NOTICES[source.kind]
        if delivery.channel != Channel.PUSH:
            address = await self.identity.verified_address(source.account_id, delivery.channel)
            if address is None:
                raise _Ended(DeliveryState.SKIPPED, "NO_VERIFIED_ADDRESS")
            return Outgoing(delivery_id, address, title, body, expire_time=source.expire_time)
        device = await session.get(Device, delivery.device_id, populate_existing=True)
        if device is None or device.account_id != source.account_id:  # signed out, or somebody else signed in
            raise _Ended(DeliveryState.SKIPPED, "NO_DEVICE")
        data = {**source.data, "notification_id": str(source.notification_id), "kind": source.kind}
        if not choice.hide_previews:
            title, body = texts.push(source.kind, source.preview)
            if source.kind == "INCOMING_CALL":
                data |= await self._call_names(source)
            elif source.kind == "SETTLEMENT_CHANGED" and source.preview:
                title, body = texts.reminder(source.preview.get("amount", ""), *await asyncio.gather(
                    self._person(source.preview.get("creditor_id")), self._person(source.account_id), self._group(source)))
        return Outgoing(delivery_id, device.push_token, title, body, data, device.platform, source.expire_time)

    async def _call_names(self, call: Notification) -> dict[str, str]:
        """For the phone, which writes the text of a ringing call itself. Leaves out what is not known."""
        group, caller = await asyncio.gather(self._group(call), self._person((call.preview or {}).get("caller_id")))
        # On one line, because people choose the names.
        names = {"group_name": " ".join(group.split()), "caller_name": " ".join(caller.split())}
        return {key: name for key, name in names.items() if name}

    async def _group(self, notification: Notification) -> str:
        return await self.group.name(str(notification.group_id)) if notification.group_id else ""

    async def _person(self, account_id: str | None) -> str:
        return await self.identity.name(account_id) if account_id else ""

    async def _may_see(self, notification: Notification) -> bool:
        return notification.group_id is None or await self.group.may_see(notification.account_id, str(notification.group_id))

    async def _send(self, provider: Provider, outgoing: Outgoing) -> str:
        try:
            async with asyncio.timeout(SEND_TIMEOUT):
                return await provider.send(outgoing)
        except (TemporaryFailure, PermanentFailure):
            raise
        except TimeoutError:
            raise TemporaryFailure("TIMEOUT") from None
        except Exception as error:  # noqa: BLE001 - whatever a provider's library does, the message is not lost
            # The type only: the text can contain the address.
            log.error("the %s provider raised %s", type(provider).__name__, type(error).__name__)
            raise TemporaryFailure("UNEXPECTED") from None


def _in_time(limit: dt.datetime | None) -> bool:
    return limit is None or store.now() < limit


def _attempted(delivery: Delivery) -> None:
    """Also counts an attempt that failed at Group or Identity: the number is part of the next attempt's key."""
    delivery.attempts, delivery.attempt_time = delivery.attempts + 1, store.now()


def _end(delivery: Delivery, source: Notification | DirectMessage, state: DeliveryState, category: str | None) -> None:
    delivery.state, delivery.error, delivery.end_time = state.value, category, store.now()
    if isinstance(source, DirectMessage):
        source.address = source.data = None  # no further use for the address, the code or the token
    if state in (DeliveryState.FAILED, DeliveryState.EXPIRED):
        log.warning("%s delivery %s ended as %s after %d attempts (%s)", delivery.channel, delivery.delivery_id,
                    state.value, delivery.attempts, category)
