"""Notification's own database: accepting requests once, and what an account sees and chooses."""
from __future__ import annotations

import datetime as dt
import uuid
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass, field

from sqlalchemy import ColumnElement, and_, case, delete, func, or_, select, tuple_, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from .models import Channel, Delivery, DeliveryState, Device, DirectMessage, Notification, NotificationState, Preferences, jobs

Position = tuple[dt.datetime, uuid.UUID]
FAN_OUT, DELIVER, FORGET = "fan_out", "deliver", "forget_preview"
#: More than anybody uses. When it is reached, the device that was seen longest ago is forgotten.
MAXIMUM_DEVICES = 20
#: A bound on the row. Far above what anybody belongs to.
MAXIMUM_MUTED_GROUPS = 1000


@dataclass(frozen=True)
class Choice:
    """The defaults were decided by Pranesh on 24 December 2026: only push."""

    push: bool = True
    email: bool = False
    sms: bool = False
    muted: frozenset[str] = field(default_factory=frozenset)
    hide_previews: bool = False
    muted_groups: frozenset[str] = field(default_factory=frozenset)

    def silences(self, kind: str, group_id: uuid.UUID | None) -> bool:
        """The end of a call always goes out: it says nothing aloud and stops a phone that already rings."""
        return group_id is not None and str(group_id) in self.muted_groups and kind != "CALL_ENDED"

    def wants(self, channel: str, kind: str, group_id: uuid.UUID | None = None) -> bool:
        on = {"PUSH": self.push, "EMAIL": self.email, "SMS": self.sms}[channel]
        return on and kind not in self.muted and not self.silences(kind, group_id)


def now() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


def parse_id(value: str) -> uuid.UUID | None:
    try:
        return uuid.UUID(value)
    except ValueError:
        return None


# --- Accepting ------------------------------------------------------------------------------------------


async def accept(session: AsyncSession, deduplication_id: str, account_ids: Collection[str], kind: str, data: Mapping[str, str],
                 group_id: uuid.UUID | None, expire_time: dt.datetime | None, preview: Mapping[str, str] | None = None) -> None:
    """Store one notification per account, and a job that delivers it. An account that already has it is left alone."""
    created = now()
    # In one order, so that two simultaneous requests wait for each other instead of blocking each other.
    rows = [{"notification_id": uuid.uuid4(), "deduplication_id": deduplication_id, "account_id": account, "kind": kind,
             "data": dict(data), "preview": dict(preview) if preview else None, "group_id": group_id,
             "expire_time": expire_time, "create_time": created}
            for account in sorted(account_ids)]
    added = await session.scalars(insert(Notification).values(rows).on_conflict_do_nothing(
        index_elements=["deduplication_id", "account_id"]).returning(Notification.notification_id))
    for notification_id in added.all():
        await jobs.schedule(session, FAN_OUT, str(notification_id), created, {"notification_id": str(notification_id)})


async def accept_message(session: AsyncSession, deduplication_id: str, kind: str, channel: Channel, address: str,
                         data: Mapping[str, str], expire_time: dt.datetime | None) -> None:
    created, message_id = now(), uuid.uuid4()
    added = await session.scalar(insert(DirectMessage).values(
        message_id=message_id, deduplication_id=deduplication_id, kind=kind, channel=channel.value, address=address,
        data=dict(data), expire_time=expire_time, create_time=created,
    ).on_conflict_do_nothing(index_elements=["deduplication_id"]).returning(DirectMessage.message_id))
    if added is not None:
        await start_delivery(session, Delivery(message_id=message_id, channel=channel.value))


async def start_delivery(session: AsyncSession, delivery: Delivery) -> None:
    delivery.delivery_id, delivery.create_time, delivery.attempts = uuid.uuid4(), now(), 0
    session.add(delivery)
    await session.flush()
    await schedule_attempt(session, delivery, delivery.create_time)


async def schedule_attempt(session: AsyncSession, delivery: Delivery, due_time: dt.datetime) -> None:
    """Every attempt is a job of its own, so that the result of the one before it is stored."""
    await jobs.schedule(session, DELIVER, f"{delivery.delivery_id}:{delivery.attempts}", due_time,
                        {"delivery_id": str(delivery.delivery_id)})


async def forget_preview(session: AsyncSession, notification_id: uuid.UUID) -> None:
    """Erase the names and words once no push message needs them any more."""
    waiting = select(Delivery.delivery_id).where(Delivery.notification_id == notification_id,
                                                 Delivery.state == DeliveryState.PENDING.value)
    await session.execute(update(Notification).where(Notification.notification_id == notification_id, ~waiting.exists())
                          .values(preview=None).execution_options(synchronize_session=False))


# --- The in-app list ------------------------------------------------------------------------------------


def _visible() -> ColumnElement[bool]:
    """Delivered and not expired: a call that stopped ringing is not shown as ringing."""
    return and_(Notification.state == NotificationState.DELIVERED.value,
                or_(Notification.expire_time.is_(None), Notification.expire_time > func.now()))


async def page(session: AsyncSession, account_id: str, after: Position | None, limit: int, *, unread_only: bool
               ) -> list[Notification]:
    """Newest first."""
    query = select(Notification).where(Notification.account_id == account_id, _visible())
    if unread_only:
        query = query.where(Notification.read.is_(False))
    if after:
        query = query.where(tuple_(Notification.deliver_time, Notification.notification_id) < after)
    return list(await session.scalars(
        query.order_by(Notification.deliver_time.desc(), Notification.notification_id.desc()).limit(limit)))


async def unread_count(session: AsyncSession, account_id: str) -> int:
    return await session.scalar(select(func.count()).select_from(Notification).where(
        Notification.account_id == account_id, _visible(), Notification.read.is_(False))) or 0


async def mark_read(session: AsyncSession, account_id: str, notification_id: uuid.UUID | None = None) -> bool:
    """One notification, or all of them. False if there was none."""
    query = update(Notification).where(Notification.account_id == account_id,
                                       Notification.state == NotificationState.DELIVERED.value)
    if notification_id:
        query = query.where(Notification.notification_id == notification_id)
    else:
        query = query.where(Notification.read.is_(False))
    found = await session.execute(query.values(read=True).returning(Notification.notification_id)
                                  .execution_options(synchronize_session=False))
    return found.first() is not None


async def delivered_since(session: AsyncSession, account_ids: Collection[str], since: dt.datetime) -> Sequence[Notification]:
    return (await session.scalars(select(Notification).where(
        Notification.account_id.in_(account_ids), Notification.deliver_time > since, _visible())
        .order_by(Notification.deliver_time, Notification.notification_id))).all()


# --- Preferences and devices ----------------------------------------------------------------------------


async def choice(session: AsyncSession, account_id: str) -> Choice:
    row = await session.get(Preferences, account_id, populate_existing=True)
    return Choice(row.push_enabled, row.email_enabled, row.sms_enabled, frozenset(row.muted_kinds),
                  row.hide_previews, frozenset(row.muted_group_ids)) if row else Choice()


async def choose(session: AsyncSession, account_id: str, new: Choice) -> None:
    """Everything except the muted groups."""
    values = {"push_enabled": new.push, "email_enabled": new.email, "sms_enabled": new.sms, "muted_kinds": sorted(new.muted),
              "hide_previews": new.hide_previews}
    await session.execute(insert(Preferences).values(account_id=account_id, **values).on_conflict_do_update(
        index_elements=["account_id"], set_=values))


async def mute_group(session: AsyncSession, account_id: str, group_id: uuid.UUID, muted: bool) -> bool:
    """One group only, so that two devices at the same time do not undo each other. False if there are too many."""
    await session.execute(insert(Preferences).values(account_id=account_id).on_conflict_do_nothing())
    row = await session.get(Preferences, account_id, with_for_update=True, populate_existing=True)
    assert row is not None  # noqa: S101 - just made sure of
    others = [one for one in row.muted_group_ids if one != str(group_id)]
    if muted and len(others) >= MAXIMUM_MUTED_GROUPS:
        return False
    row.muted_group_ids = [*others, str(group_id)] if muted else others
    await session.flush()
    return True


async def devices(session: AsyncSession, account_id: str) -> list[Device]:
    return list(await session.scalars(select(Device).where(Device.account_id == account_id).order_by(Device.device_id)))


async def register_device(session: AsyncSession, account_id: str, platform: str, push_token: str) -> uuid.UUID:
    """The same token again keeps its device ID. If somebody else signed in on the device, it is now theirs only."""
    new = insert(Device).values(device_id=uuid.uuid4(), account_id=account_id, platform=platform, push_token=push_token,
                                seen_time=now())
    device_id = await session.scalar(new.on_conflict_do_update(index_elements=["push_token"], set_={
        # A new ID for a new person, so the old one cannot remove it, and nothing meant for the old one arrives.
        "device_id": case((Device.account_id == new.excluded.account_id, Device.device_id), else_=new.excluded.device_id),
        "account_id": new.excluded.account_id, "platform": new.excluded.platform, "seen_time": new.excluded.seen_time,
    }).returning(Device.device_id))
    assert device_id is not None  # noqa: S101 - inserted or updated
    kept = select(Device.device_id).where(Device.account_id == account_id).order_by(
        Device.seen_time.desc(), Device.device_id).limit(MAXIMUM_DEVICES)
    await session.execute(delete(Device).where(Device.account_id == account_id, Device.device_id.not_in(kept))
                          .execution_options(synchronize_session=False))
    return device_id


async def unregister_device(session: AsyncSession, account_id: str, device_id: uuid.UUID) -> None:
    await session.execute(delete(Device).where(Device.device_id == device_id, Device.account_id == account_id)
                          .execution_options(synchronize_session=False))
