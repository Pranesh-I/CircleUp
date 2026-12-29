"""Accepting requests: stored before the answer, once per deduplication ID, only from the right callers (CU-092)."""
from __future__ import annotations

import asyncio
import uuid

import pytest
from conftest import soon
from google.protobuf.timestamp_pb2 import Timestamp
from sqlalchemy import func, select

from circleup.notification.v1 import notification_pb2 as m
from notification_svc.models import Delivery, DirectMessage, Notification, jobs


async def rows(world, deduplication_id: str) -> int:
    async with world.sessions() as session:
        return await session.scalar(select(func.count()).select_from(Notification).where(
            Notification.deduplication_id == deduplication_id))


async def test_a_notification_is_stored_with_its_job_before_the_answer(world):
    one, two, key = world.new_account(), world.new_account(), uuid.uuid4().hex
    assert await world.notify(one, two, two.upper(), deduplication_id=key, data={"event_id": "e"}, expire_time=soon()) == 2
    stored = await world.notification(one)
    assert (stored.state, stored.kind) == ("ACCEPTED", "EVENT_REMINDER")
    assert (stored.data, stored.deduplication_id) == ({"event_id": "e"}, key)
    async with world.sessions() as session:
        job = (await session.execute(select(jobs.table).where(jobs.table.c.key == str(stored.notification_id)))).one()
    assert job.finish_time is None and job.payload == {"notification_id": str(stored.notification_id)}
    assert await world.listed(one) == []  # accepted is not delivered


async def test_a_repeat_is_ignored_and_new_recipients_are_added(world):
    one, two, key = world.new_account(), world.new_account(), uuid.uuid4().hex
    device, token = await world.register(one)
    for _ in range(2):
        assert await world.notify(one, deduplication_id=key) == 1
        await world.run_jobs()
    assert await world.notify(one, two, deduplication_id=key, kind=m.NOTIFICATION_KIND_ACCOUNT_NOTICE) == 2
    await world.run_jobs()
    assert await rows(world, key) == 2
    assert len(await world.listed(one)) == len(await world.listed(two)) == len(world.push.to(token)) == 1
    assert (await world.listed(one))[0].kind == m.NOTIFICATION_KIND_EVENT_REMINDER


async def test_the_same_request_many_times_at_once(world):
    people, key = [world.new_account() for _ in range(5)], uuid.uuid4().hex
    tokens = [(await world.register(p))[1] for p in people]
    orders = (people, people[::-1]) * 5
    assert await asyncio.gather(*(world.notify(*order, deduplication_id=key) for order in orders)) == [5] * 10
    assert await rows(world, key) == 5
    await asyncio.gather(*(world.run_jobs() for _ in range(4)))  # as several replicas would
    assert [len(world.push.to(t)) for t in tokens] == [1] * 5


async def test_the_same_message_many_times_at_once(world):
    key, address = uuid.uuid4().hex, f"{uuid.uuid4()}@example.com"
    await asyncio.gather(*(world.message(deduplication_id=key, email=address) for _ in range(8)))
    await asyncio.gather(*(world.run_jobs() for _ in range(4)))
    await world.message(deduplication_id=key, email=address)
    await world.run_jobs()
    (sent,) = world.email.to(address)
    assert "123456" in sent.body


@pytest.mark.parametrize("values", [
    {"deduplication_id": ""}, {"deduplication_id": "x" * 201}, {"deduplication_id": "a\nb"}, {"account_ids": []},
    {"account_ids": ["x"]}, {"account_ids": [str(uuid.uuid4()) for _ in range(501)]}, {"kind": 0}, {"kind": 99},
    {"kind": m.NOTIFICATION_KIND_CONTACT_VERIFICATION}, {"group_id": "x"}, {"data": {"a": "x" * 501}}, {"data": {"a": "\x00"}},
    {"data": {str(n): "" for n in range(21)}}, {"expire_time": Timestamp(seconds=10**15)},
], ids=lambda v: str(v)[:40])
async def test_refused_notifications(world, fails, values):
    with fails("INVALID_ARGUMENT"):
        await world.notify(world.new_account(), **values)


@pytest.mark.parametrize("values", [
    {}, {"email": ""}, {"email": "nobody"}, {"email": "a@b c"}, {"email": "a@b\r\nBcc: c@d"}, {"phone": "12345"},
    {"phone": "+0123456789"}, {"email": "a@b", "data": {}}, {"email": "a@b", "kind": m.NOTIFICATION_KIND_INCOMING_CALL},
], ids=str)
async def test_refused_messages(world, fails, values):
    with fails("INVALID_ARGUMENT"):
        await world.message(**values)


async def test_only_the_named_services_send(world, fails):
    account = world.new_account()
    with fails("PERMISSION_DENIED", "PEER_NOT_AUTHORIZED"):
        await world.notify(account, workload="api-gateway")
    for workload in ("api-gateway", "event-svc"):
        with fails("PERMISSION_DENIED", "PEER_NOT_AUTHORIZED"):
            await world.message(workload=workload, email="a@example.com")


async def test_a_request_that_has_already_expired_is_answered_and_not_stored(world):
    account, key = world.new_account(), uuid.uuid4().hex
    assert await world.notify(account, deduplication_id=key, expire_time=soon(-1)) == 0
    await world.message(deduplication_id=key, email="a@example.com", expire_time=soon(-1))
    async with world.sessions() as session:
        assert await rows(world, key) == 0
        assert await session.scalar(select(DirectMessage).where(DirectMessage.deduplication_id == key)) is None


async def test_without_a_provider_a_message_is_refused_so_that_the_caller_keeps_it(world, fails):
    """The state of the real service until there are provider accounts."""
    object.__setattr__(world.work.providers, "email", None)
    key = uuid.uuid4().hex
    with fails("UNAVAILABLE"):
        await world.message(deduplication_id=key, email="a@example.com")
    async with world.sessions() as session:
        assert await session.scalar(select(DirectMessage).where(DirectMessage.deduplication_id == key)) is None
    account = world.new_account()
    await world.prefer(account, email=True)
    await world.notify(account)
    await world.run_jobs()
    delivery = (await world.deliveries(account))["EMAIL"]
    assert (delivery.state, delivery.error, delivery.attempts) == ("FAILED", "NO_PROVIDER", 0)
    assert len(await world.listed(account)) == 1  # the list in the app does not need one


async def test_nothing_is_left_of_a_message_after_it_was_sent(world):
    key, address = uuid.uuid4().hex, f"{uuid.uuid4()}@example.com"
    await world.message(deduplication_id=key, email=address)
    await world.run_jobs()
    async with world.sessions() as session:
        message = await session.scalar(select(DirectMessage).where(DirectMessage.deduplication_id == key))
        delivery = await session.scalar(select(Delivery).where(Delivery.message_id == message.message_id))
        mine = jobs.table.c.payload["delivery_id"].astext == str(delivery.delivery_id)
        job = (await session.execute(select(jobs.table).where(mine))).one()
    assert (message.address, message.data) == (None, None)
    assert (delivery.state, delivery.attempts, delivery.provider_reference) == ("SENT", 1, "ref-1")
    assert set(job.payload) == {"delivery_id"}
