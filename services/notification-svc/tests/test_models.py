"""The database refuses what must never be true (CU-091). circleup-db tests the migration itself."""
from __future__ import annotations

import datetime as dt
import uuid

import pytest
from sqlalchemy.exc import IntegrityError

from notification_svc.models import Delivery, Device, DirectMessage, Notification, Preferences
from notification_svc.store import Choice

NOW = dt.datetime(2026, 12, 24, tzinfo=dt.timezone.utc)


def notification(**values) -> Notification:
    return Notification(**({"notification_id": uuid.uuid4(), "deduplication_id": "d", "account_id": "a", "kind": "K",
                            "data": {}} | values))


def message(**values) -> DirectMessage:
    return DirectMessage(**({"message_id": uuid.uuid4(), "deduplication_id": uuid.uuid4().hex, "kind": "K", "channel": "EMAIL",
                             "address": "a@example.com", "data": {}} | values))


async def test_defaults(db_session):
    stored, chosen = notification(), Preferences(account_id="a")
    db_session.add_all([stored, chosen])
    await db_session.flush()
    await db_session.refresh(stored)
    await db_session.refresh(chosen)
    assert (stored.state, stored.read, stored.deliver_time) == ("ACCEPTED", False, None)
    assert Choice(chosen.push_enabled, chosen.email_enabled, chosen.sms_enabled, frozenset(chosen.muted_kinds)) == Choice()


@pytest.mark.parametrize("make", [
    lambda: notification(account_id=""), lambda: notification(deduplication_id=""), lambda: notification(kind=""),
    lambda: notification(state="OTHER"), lambda: notification(state="DELIVERED"), lambda: notification(deliver_time=NOW),
    lambda: message(deduplication_id=""), lambda: message(channel="PUSH"), lambda: message(address=None),
    lambda: message(data=None),
    lambda: Device(device_id=uuid.uuid4(), account_id="a", platform="OTHER", push_token="t"),
    lambda: Device(device_id=uuid.uuid4(), account_id="a", platform="IOS", push_token=""),
    lambda: Preferences(account_id=""),
])
async def test_impossible_rows(db_session, make):
    db_session.add(make())
    with pytest.raises(IntegrityError):
        await db_session.flush()


@pytest.mark.parametrize("values", [
    {"channel": "OTHER"}, {"channel": "PUSH"}, {"device_id": uuid.uuid4()}, {"state": "OTHER"}, {"state": "SENT"},
    {"end_time": NOW}, {"attempts": -1}, {"notification_id": None}, {"message_id": uuid.uuid4()},
], ids=lambda v: str(v)[:30])
async def test_impossible_deliveries(db_session, values):
    stored = notification()
    db_session.add(stored)
    await db_session.flush()
    good = {"delivery_id": uuid.uuid4(), "notification_id": stored.notification_id, "channel": "EMAIL"}
    db_session.add(Delivery(**(good | values)))
    with pytest.raises(IntegrityError):
        await db_session.flush()


async def test_many_direct_messages_over_the_same_channel(db_session):
    messages = [message() for _ in range(3)]
    db_session.add_all(messages)
    await db_session.flush()
    db_session.add_all([Delivery(delivery_id=uuid.uuid4(), message_id=m.message_id, channel="EMAIL") for m in messages])
    await db_session.flush()


async def test_nothing_exists_twice(db_session):
    stored, device, direct = notification(), uuid.uuid4(), message()
    db_session.add_all([stored, direct])
    await db_session.flush()
    for make in (
        lambda: notification(), lambda: message(deduplication_id="same"),
        lambda: Delivery(delivery_id=uuid.uuid4(), notification_id=stored.notification_id, channel="EMAIL"),
        lambda: Delivery(delivery_id=uuid.uuid4(), message_id=direct.message_id, channel="EMAIL"),
        lambda: Delivery(delivery_id=uuid.uuid4(), notification_id=stored.notification_id, channel="PUSH", device_id=device),
        lambda: Device(device_id=uuid.uuid4(), account_id="a", platform="IOS", push_token="same"),
    ):
        if make().__class__ is not Notification:
            db_session.add(make())
            await db_session.flush()
        with pytest.raises(IntegrityError):
            async with db_session.begin_nested():
                db_session.add(make())
