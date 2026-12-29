"""One step of run.mjs, inside a service's container: publish <n> | fail <n> | apply <n>."""
from __future__ import annotations

import asyncio
import importlib
import sys

from sqlalchemy import func, select

from circleup.common.v1 import events_pb2
from circleup_db import DatabaseSettings, create_engine, session_factory
from circleup_events import BrokerSettings, Consumer, Handler, Relay
from circleup_events.consumer import MAX_ATTEMPTS
from circleup_grpc.observability import configure_logging

step, wanted = sys.argv[1], int(sys.argv[2])
configure_logging("steps")


async def main() -> None:
    broker = BrokerSettings.from_env()
    messaging = importlib.import_module(f"{broker.service.replace('-', '_')}.models").messaging
    engine = create_engine(DatabaseSettings.from_env())
    sessions = session_factory(engine)
    applied: list[str] = []
    failures: list[str] = []

    async def count(condition) -> int:
        async with sessions() as session:
            return await session.scalar(select(func.count()).where(condition))

    async def fail(session, event) -> None:
        failures.append(event.event_id)
        raise RuntimeError

    async def apply(session, event) -> None:
        applied.append(event.account_data_erased.account_id)

    async def sent() -> bool:
        return await count(messaging.outbox.c.publish_time.is_(None)) == 0

    async def received() -> bool:
        return await count(messaging.inbox.c.event_id.is_not(None)) >= wanted

    async def given_up() -> bool:
        return len(failures) == wanted * MAX_ATTEMPTS

    if step == "publish":
        for number in range(wanted):
            async with sessions.begin() as session:
                await messaging.publish(session, events_pb2.AccountDataErased(
                    account_id=f"synthetic-{number}", outcome=events_pb2.ERASURE_OUTCOME_ERASED))
        work, done = Relay(messaging, sessions).run(broker), sent
    else:
        handler = Handler(fail if step == "fail" else apply)
        work = Consumer(messaging, sessions, {"account_data_erased": handler}, retry_seconds=0.01).run(broker)
        done = received if step == "apply" else given_up
    task = asyncio.create_task(work)
    try:
        async with asyncio.timeout(20):
            while not await done():  # noqa: ASYNC110 - polls a database
                await asyncio.sleep(0.1)
        await asyncio.sleep(1)  # a second copy would arrive now
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
        await engine.dispose()
    if step == "apply":
        print(sorted(applied))


asyncio.run(main())
