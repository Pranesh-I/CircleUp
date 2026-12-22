"""Domain events over the real broker, run by verify-stack.mjs from data_net.

Uses each service's own certificate, broker password and database. The secrets
folder is mounted read-only for this check only; no service has it.

Usage: check_broker.py access | deliver | store | recover
"""
from __future__ import annotations

import asyncio
import sys
import time
from dataclasses import replace
from pathlib import Path

import aio_pika
from aiormq.exceptions import ChannelAccessRefused
from sqlalchemy import MetaData, text

from circleup.common.v1 import audit_pb2, events_pb2
from circleup_db import DatabaseSettings, create_engine, session_factory
from circleup_events import BrokerSettings, Consumer, Handler, Messaging, Relay
from circleup_events.contract import DEAD_EXCHANGE, EVENT_TYPES, EXCHANGE
from circleup_grpc import SERVICE_PORTS

SECRETS = Path("/secrets")
DENIED = ChannelAccessRefused


def tls_dir(name: str) -> Path:
    """Links in memory that give this workload the file layout its container has."""
    folder = Path("/tmp") / name  # noqa: S108 - a private tmpfs in a throwaway container
    if not folder.exists():
        folder.mkdir()
        (folder / "ca.crt").symlink_to(SECRETS / "pki/runtime/ca.crt")
        for file in ("tls.crt", "tls.key"):
            (folder / file).symlink_to(SECRETS / "pki/runtime" / name / file)
    return folder


class Service:
    def __init__(self, name: str) -> None:
        package = name.replace("-", "_")
        password = (SECRETS / f"{package}_broker_password.txt").read_text()
        self.broker = BrokerSettings(service=name, host="rabbitmq", password=password, tls_dir=tls_dir(name))
        self.messaging = Messaging(MetaData(schema=package))
        settings = DatabaseSettings(host="postgres", name=package.replace("_svc", "_db"), user=f"{package}_app", schema=package,
                                    password=(SECRETS / f"{package}_app_password.txt").read_text())
        self.engine = create_engine(settings)
        self.sessions = session_factory(self.engine)

    async def publish(self, payload) -> str:
        async with self.sessions.begin() as session:
            return await self.messaging.publish(session, payload)

    async def received(self, event_id: str) -> bool:
        async with self.sessions() as session:
            return bool(await session.scalar(text("SELECT count(*) FROM inbox WHERE event_id = :i"), {"i": event_id}))


async def refused(action) -> bool:
    try:
        await action
    except DENIED:
        return True
    return False


async def access() -> None:
    async def allowed(name: str) -> None:
        settings = Service(name).broker
        async with await settings.connect() as connection:
            for kind in EVENT_TYPES.values():
                for other in kind.consumers:
                    channel = await connection.channel()
                    queue = await channel.get_queue(kind.queue(other), ensure=False)
                    consume = queue.consume(lambda m: asyncio.sleep(0))
                    if other == name:
                        await queue.cancel(await consume)
                    else:
                        assert await refused(consume), f"{name} reads {kind.queue(other)}"

            async def send(exchange: str, key: str, user: str | None = None) -> None:
                channel = await connection.channel()
                target = channel.default_exchange if not exchange else await channel.get_exchange(exchange, ensure=False)
                await target.publish(aio_pika.Message(b"x", user_id=user), key, timeout=5)

            for kind in EVENT_TYPES.values():
                if name not in kind.producers:
                    assert await refused(send(EXCHANGE, kind.routing_key)), f"{name} publishes {kind.routing_key}"
            queue = next(iter(EVENT_TYPES.values())).queue("group-svc")
            assert await refused(send("", queue)) and await refused(send(DEAD_EXCHANGE, queue)), f"{name}: side door"
            channel = await connection.channel()
            assert await refused(channel.declare_queue("mine")), f"{name} creates a queue"

    await asyncio.gather(*(allowed(name) for name in SERVICE_PORTS))
    print("PASS: each of eight broker users reaches only its own queues and event types, and creates nothing")

    media = Service("media-svc").broker
    async with await media.connect() as connection:
        exchange = await (await connection.channel()).get_exchange(EXCHANGE, ensure=False)
        try:
            await exchange.publish(aio_pika.Message(b"x", user_id="identity-svc"), "audit.recorded", timeout=5)
        except (aio_pika.exceptions.AMQPError, aio_pika.exceptions.ChannelInvalidStateError):
            pass
        else:
            raise AssertionError("another user's name was accepted")
    for wrong in (replace(media, password="0" * 64), replace(media, service="identity-svc")):
        try:
            await wrong.connect()
        except aio_pika.exceptions.AMQPError:
            continue
        raise AssertionError("wrong credentials accepted")
    print("PASS: a forged sender and wrong credentials are refused")


async def until(condition, seconds: float) -> float:
    started = time.monotonic()
    async with asyncio.timeout(seconds):
        while not await condition():  # noqa: ASYNC110 - polls a database, no event to await
            await asyncio.sleep(0.05)
    return time.monotonic() - started


async def workers(*jobs):
    return [asyncio.create_task(j) for j in jobs]


async def deliver() -> None:
    identity, group, media = Service("identity-svc"), Service("group-svc"), Service("media-svc")
    applied: list[str] = []

    async def erase(session, event) -> None:
        applied.append(event.event_id)
        await group.messaging.publish(session, events_pb2.AccountDataErased(
            account_id=event.account_deleted.account_id, deletion_event_id=event.event_id,
            outcome=events_pb2.ERASURE_OUTCOME_ERASED))

    reports: list[str] = []

    async def report(session, event) -> None:
        reports.append(event.account_data_erased.deletion_event_id)

    async def audit(session, event) -> None:
        raise RuntimeError

    tasks = await workers(
        Relay(identity.messaging, identity.sessions).run(identity.broker),
        Relay(group.messaging, group.sessions).run(group.broker),
        Relay(media.messaging, media.sessions).run(media.broker),
        Consumer(group.messaging, group.sessions, {"account_deleted": Handler(erase), "audit_recorded": Handler(audit)},
                 retry_seconds=0.01).run(group.broker),
        Consumer(identity.messaging, identity.sessions, {"account_data_erased": Handler(report)}).run(identity.broker))
    await asyncio.sleep(1)
    event_id = await identity.publish(events_pb2.AccountDeleted(account_id="synthetic"))

    async def arrived() -> bool:
        return await group.received(event_id)

    seconds = await until(arrived, 5)

    async def reported() -> bool:
        return event_id in reports

    await until(reported, 5)
    print(f"PASS: account deletion reached Group {seconds:.2f} s after the commit, and its report reached Identity")
    async with identity.sessions.begin() as session:
        assert await identity.messaging.republish(session, event_id)
    await asyncio.sleep(2)
    assert applied.count(event_id) == 1 and reports.count(event_id) == 1, (applied, reports)
    print("PASS: a republished event is not applied twice")
    # The handler always fails; verify-stack.mjs then finds this event in the dead-letter queue.
    await media.publish(events_pb2.AuditRecorded(operation=audit_pb2.AUDIT_OPERATION_REPORTED_PHOTO_VIEWED))
    await asyncio.sleep(3)
    for task in tasks:
        task.cancel()
    await asyncio.gather(*tasks, return_exceptions=True)


async def store() -> None:
    """Commit while the broker is stopped, and keep relaying until it is back."""
    group = Service("group-svc")
    event_id = await group.publish(events_pb2.RulesChanged(rules_revision=1))
    print("COMMITTED", flush=True)
    [task] = await workers(Relay(group.messaging, group.sessions).run(group.broker))

    async def sent() -> bool:
        async with group.sessions() as session:
            query = text("SELECT publish_time IS NOT NULL FROM outbox WHERE event_id = :i")
            return bool(await session.scalar(query, {"i": event_id}))

    await until(sent, 90)
    task.cancel()
    print("PASS: an event committed while the broker was down is sent once it returns")


async def recover() -> None:
    """The broker restarted with the event queued; both consumers must still get it."""
    for name in ("location-svc", "call-svc"):
        service, seen = Service(name), []

        async def apply(session, event, seen=seen) -> None:
            seen.append(event.rules_changed.rules_revision)

        consumer = Consumer(service.messaging, service.sessions, {"rules_changed": Handler(apply)})
        [task] = await workers(consumer.run(service.broker))

        async def got(seen=seen) -> bool:
            return seen == [1]

        await until(got, 15)
        task.cancel()
    print("PASS: queued events survive a broker restart and reach every consumer")


if __name__ == "__main__":
    asyncio.run({"access": access, "deliver": deliver, "store": store, "recover": recover}[sys.argv[1]]())
