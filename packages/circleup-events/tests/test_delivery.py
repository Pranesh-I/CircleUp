"""CU-016: outbox and inbox behaviour on PostgreSQL. verify-stack.mjs covers the real broker."""
from __future__ import annotations

import asyncio
import datetime as dt
import uuid

import pytest
from sqlalchemy import exc, func, select

from circleup.common.v1 import audit_pb2, events_pb2
from circleup_events import Consumer, Handler, Relay, event_workers
from circleup_events.config import BrokerSettings
from circleup_events.contract import EVENT_TYPES
from circleup_grpc.observability import request_id_var
from group_svc.models import messaging as group_messaging
from identity_svc.models import messaging as identity_messaging

AUDIT = events_pb2.AuditRecorded(operation=audit_pb2.AUDIT_OPERATION_ACCOUNT_SUSPENDED, actor_account_id="admin", target_id="a1")
KIND = EVENT_TYPES["audit_recorded"]


async def count(sessions, table):
    async with sessions() as session:
        return await session.scalar(select(func.count()).select_from(table))


async def publish(sessions, payload=AUDIT):
    async with sessions.begin() as session:
        return await identity_messaging.publish(session, payload)


def collector(sent, failures=0):
    async def send(event_id, routing_key, body):
        if len(sent) < failures:
            sent.append(None)
            raise ConnectionError
        sent.append((event_id, routing_key, events_pb2.DomainEvent.FromString(body)))

    return send


def message(**changes):
    fields = {"event_id": str(uuid.uuid4()), "producer": "identity-svc", "audit_recorded": AUDIT, **changes}
    return events_pb2.DomainEvent(**fields).SerializeToString()


async def test_event_exists_only_if_the_transaction_commits(identity):
    with pytest.raises(RuntimeError):
        async with identity.begin() as session:
            await identity_messaging.publish(session, AUDIT)
            raise RuntimeError
    assert await count(identity, identity_messaging.outbox) == 0


async def test_relay_sends_once_and_keeps_the_event_id(identity):
    request_id_var.set("r-1")
    event_id, sent = await publish(identity), []
    relay = Relay(identity_messaging, identity)
    assert await relay.flush(collector(sent)) == 1 and await relay.flush(collector(sent)) == 0
    [(sent_id, key, event)] = sent
    assert sent_id == event.event_id == event_id and key == "audit.recorded"
    assert event.producer == "identity-svc" and event.correlation_id == "r-1" and event.audit_recorded == AUDIT
    async with identity.begin() as session:
        assert await identity_messaging.republish(session, event_id)
        assert not await identity_messaging.republish(session, str(uuid.uuid4()))
    await relay.flush(collector(sent))
    assert [s[0] for s in sent] == [event_id, event_id]


async def test_unconfirmed_event_stays_and_is_retried_later(identity):
    await publish(identity)
    sent, relay, table = [], Relay(identity_messaging, identity), identity_messaging.outbox
    await relay.flush(collector(sent, failures=1))
    async with identity() as session:
        row = (await session.execute(select(table))).one()
    assert row.publish_time is None and row.attempts == 1 and row.next_attempt_time > row.create_time
    assert await relay.flush(collector(sent)) == 0, "not before the delay"
    async with asyncio.timeout(10):
        while not await relay.flush(collector(sent)):
            await asyncio.sleep(0.1)
    assert len(sent) == 2


async def test_two_relays_do_not_send_the_same_event(identity):
    for _ in range(5):
        await publish(identity)
    sent = []

    async def slow(event_id, routing_key, body):
        await asyncio.sleep(0.1)
        sent.append(event_id)

    await asyncio.gather(*(Relay(identity_messaging, identity).flush(slow) for _ in range(2)))
    assert len(sent) == len(set(sent)) == 5


async def test_prune_keeps_unsent_events(identity):
    await publish(identity)
    later = dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=1)
    for expected in (1, 0):
        async with identity.begin() as session:
            await identity_messaging.prune(session, later)
        assert await count(identity, identity_messaging.outbox) == expected
        await Relay(identity_messaging, identity).flush(collector([]))


async def test_event_is_applied_exactly_once(group):
    applied, repeated, body = [], [], message(correlation_id="r-9")

    async def apply(session, event):
        applied.append(request_id_var.get())

    async def repeat(session, event):
        repeated.append(event.event_id)

    consumer = Consumer(group_messaging, group, {"audit_recorded": Handler(apply, repeat)})
    # Two deliveries at the same moment, then a third.
    assert await asyncio.gather(*(consumer.process(KIND, body, "identity-svc") for _ in range(2))) == [True, True]
    assert await consumer.process(KIND, body, "identity-svc")
    assert applied == ["r-9"] and len(repeated) == 2 and await count(group, group_messaging.inbox) == 1


async def test_failed_handler_is_retried_then_dead_lettered(group):
    calls = []

    async def apply(session, event):
        calls.append(1)
        if event.audit_recorded.reason == "poison" or len(calls) < 3:
            raise RuntimeError

    consumer = Consumer(group_messaging, group, {"audit_recorded": Handler(apply)}, retry_seconds=0)
    assert await consumer.process(KIND, message(), "identity-svc") and len(calls) == 3
    calls.clear()
    poison = events_pb2.AuditRecorded(reason="poison")
    assert not await consumer.process(KIND, message(audit_recorded=poison), "identity-svc") and len(calls) == 6
    assert await count(group, group_messaging.inbox) == 1, "a failed event is not marked as received"


async def test_an_outage_never_uses_up_the_attempts(group):
    calls = []

    async def apply(session, event):
        calls.append(1)
        if len(calls) <= 20:
            raise exc.OperationalError("select", {}, Exception())

    consumer = Consumer(group_messaging, group, {"audit_recorded": Handler(apply)}, retry_seconds=0)
    assert await consumer.process(KIND, message(), "identity-svc") and len(calls) == 21


@pytest.mark.parametrize(("body", "user"), [
    (b"\xff\xff", "identity-svc"),
    (message(event_id="x"), "identity-svc"),
    (message(), "media-svc"),
    (message(), None),
    (message(producer="group-svc"), "group-svc"),
    (events_pb2.DomainEvent(event_id=str(uuid.uuid4()), producer="identity-svc",
                            account_deleted=events_pb2.AccountDeleted()).SerializeToString(), "identity-svc"),
])
async def test_forged_or_malformed_events_are_rejected(group, body, user):
    async def apply(session, event):
        raise AssertionError("must not run")

    consumer = Consumer(group_messaging, group, {"audit_recorded": Handler(apply)})
    assert not await consumer.process(KIND, body, user)
    assert await count(group, group_messaging.inbox) == 0


async def test_services_cannot_publish_or_consume_other_events(identity):
    async with identity() as session:
        with pytest.raises(ValueError, match="may not publish"):
            await identity_messaging.publish(session, events_pb2.RulesChanged(rules_revision=1))
    with pytest.raises(ValueError, match="does not consume"):
        Consumer(identity_messaging, identity, {"audit_recorded": Handler(None)})


async def test_service_starts_without_a_broker(identity, tmp_path):
    settings = BrokerSettings(service="identity-svc", host="127.0.0.1", port=1, password="x", tls_dir=tmp_path)
    async with asyncio.timeout(5):
        async with event_workers(settings, identity_messaging, identity, {}):
            await publish(identity)
            await asyncio.sleep(0.2)
    assert await count(identity, identity_messaging.outbox) == 1
