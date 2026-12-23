"""CU-052: timed jobs and cleanup on PostgreSQL. tests/e2e/events covers dead letters on the real broker."""
from __future__ import annotations

import asyncio
import datetime as dt
import logging

import pytest
from sqlalchemy import Column, Integer, MetaData, Table, Text, create_engine, func, pool, select, text, update
from sqlalchemy.ext.asyncio import create_async_engine

from circleup.common.v1 import audit_pb2, events_pb2
from circleup_db import migrate, session_factory
from circleup_db.models import NAMING_CONVENTION
from circleup_db.testing import admin_url, disposable_database
from circleup_events import BrokerSettings, JobRunner, Jobs, Relay, event_workers
from circleup_events import jobs as jobs_module
from circleup_events.cleanup import delete_sent_events
from circleup_grpc import Actor
from circleup_grpc.context import actor_var
from identity_svc.models import messaging

metadata = MetaData(schema="identity_svc", naming_convention=NAMING_CONVENTION)
jobs = Jobs(metadata)
effect = Table("effect", metadata, Column("id", Integer, primary_key=True), Column("job", Text, nullable=False))
PAST = dt.datetime.now(dt.timezone.utc) - dt.timedelta(minutes=1)
FUTURE = PAST + dt.timedelta(hours=1)


@pytest.fixture
async def sessions():
    with disposable_database("identity_svc", admin_url()) as database:
        migrate.upgrade("identity_svc", database.migrator)
        owner = create_engine(database.migrator.url, poolclass=pool.NullPool)
        metadata.create_all(owner)
        owner.dispose()
        engine = create_async_engine(database.app.url, poolclass=pool.NullPool)
        yield session_factory(engine)
        await engine.dispose()


async def remind(session, job):
    await session.execute(effect.insert().values(job=f"{job.key}:{job.payload.get('n', 0)}"))


def runner(sessions, handler=remind):
    return JobRunner(jobs, sessions, {"remind": handler})


async def schedule(sessions, key="a", due=PAST, n=0):
    async with sessions.begin() as session:
        return await jobs.schedule(session, "remind", key, due, {"n": n})


async def make_due(sessions):
    async with sessions.begin() as session:
        await session.execute(update(jobs.table).values(next_attempt_time=PAST))


async def effects(sessions):
    async with sessions() as session:
        return sorted((await session.execute(select(effect.c.job))).scalars())


async def only_row(sessions):
    async with sessions() as session:
        return (await session.execute(select(jobs.table))).one()


async def test_a_due_job_runs_once_and_an_early_one_waits(sessions):
    await schedule(sessions, "due")
    await schedule(sessions, "early", FUTURE)
    assert await runner(sessions).run_next() and not await runner(sessions).run_next()
    assert await effects(sessions) == ["due:0"]


async def test_a_job_exists_only_if_the_transaction_commits(sessions):
    with pytest.raises(RuntimeError):
        async with sessions.begin() as session:
            await jobs.schedule(session, "remind", "a", PAST)
            raise RuntimeError
    assert not await runner(sessions).run_next()


async def test_scheduling_again_moves_a_waiting_job_and_never_repeats_a_finished_one(sessions):
    assert await schedule(sessions, due=FUTURE, n=1) and await schedule(sessions, due=PAST, n=2)
    assert await runner(sessions).run_next()
    assert not await schedule(sessions, n=3) and not await runner(sessions).run_next()
    assert await effects(sessions) == ["a:2"]


async def test_scheduling_at_the_same_moment_creates_one_job(sessions):
    assert all(await asyncio.gather(*(schedule(sessions, n=n) for n in range(5))))
    assert await runner(sessions).run_next() and not await runner(sessions).run_next()


async def test_a_waiting_job_can_be_cancelled(sessions):
    await schedule(sessions)
    for expected in (True, False):
        async with sessions.begin() as session:
            assert await jobs.cancel(session, "remind", "a") is expected
    assert not await runner(sessions).run_next()


async def test_many_runners_run_each_job_once_and_do_not_wait_for_each_other(sessions):
    for n in range(4):
        await schedule(sessions, str(n))
    together = asyncio.Barrier(4)

    async def handler(session, job):
        async with asyncio.timeout(10):
            await together.wait()  # passes only while all four jobs are running
        await remind(session, job)

    assert all(await asyncio.gather(*(runner(sessions, handler).run_next() for _ in range(4))))
    assert not await runner(sessions).run_next()
    assert await effects(sessions) == ["0:0", "1:0", "2:0", "3:0"]


async def test_a_failure_undoes_the_changes_and_is_retried_with_growing_delays(sessions, caplog):
    await schedule(sessions)
    seen, delays = [], []

    async def handler(session, job):
        seen.append((job.job_id, job.attempts))
        await remind(session, job)
        if len(seen) <= 6:
            raise RuntimeError("secret detail")

    for attempt in range(1, 7):
        assert await runner(sessions, handler).run_next()
        assert not await runner(sessions, handler).run_next(), "not before the delay"
        row = await only_row(sessions)
        assert row.attempts == attempt and row.finish_time is None
        async with sessions() as session:
            delays.append((row.next_attempt_time - await session.scalar(select(func.now()))).total_seconds())
        await make_due(sessions)
    assert all(late > early * 1.5 for early, late in zip(delays, delays[1:], strict=False)), delays
    assert await effects(sessions) == []
    assert await runner(sessions, handler).run_next() and await effects(sessions) == ["a:0"]
    assert seen == [(str(row.job_id), n) for n in range(7)], "the ID never changes"
    levels = [r.levelno for r in caplog.records if r.name == "circleup_events.jobs"]
    assert levels == [logging.WARNING] * 5 + [logging.ERROR], "an alert from the sixth failure"
    assert row.name in caplog.text and str(row.job_id) in caplog.text and "secret detail" not in caplog.text


async def test_the_delay_has_a_limit(sessions):
    await schedule(sessions)
    async with sessions.begin() as session:
        await session.execute(update(jobs.table).values(attempts=5000))

    async def fail(session, job):
        raise RuntimeError

    await runner(sessions, fail).run_next()
    row = await only_row(sessions)
    assert row.next_attempt_time - row.create_time < dt.timedelta(seconds=jobs_module.MAX_DELAY + 60)


async def test_a_failing_job_does_not_hold_up_others(sessions):
    await schedule(sessions, "bad", PAST - dt.timedelta(hours=1))
    await schedule(sessions, "good")

    async def handler(session, job):
        if job.key == "bad":
            await session.execute(text("SELECT 1/0"))
        await remind(session, job)

    assert await runner(sessions, handler).run_next() and await runner(sessions, handler).run_next()
    assert await effects(sessions) == ["good:0"]


async def test_a_job_that_hangs_is_stopped_and_retried(sessions, monkeypatch):
    monkeypatch.setattr(jobs_module, "HANDLER_TIMEOUT", 0.2)
    await schedule(sessions)
    assert await runner(sessions, lambda session, job: asyncio.sleep(60)).run_next()
    assert (await only_row(sessions)).attempts == 1


@pytest.mark.parametrize("crash", ["service", "database connection"])
async def test_an_interrupted_job_is_neither_lost_nor_repeated(sessions, crash):
    await schedule(sessions)
    started, backend = asyncio.Event(), []

    async def handler(session, job):
        await remind(session, job)
        backend.append(await session.scalar(text("SELECT pg_backend_pid()")))
        started.set()
        await asyncio.sleep(0.5 if crash != "service" else 60)

    running = asyncio.create_task(runner(sessions, handler).run_next())
    await started.wait()
    if crash == "service":
        running.cancel()
        await asyncio.gather(running, return_exceptions=True)
    else:
        async with sessions() as session:
            await session.execute(text("SELECT pg_terminate_backend(:p)"), {"p": backend[0]})
        assert await running
        await make_due(sessions)
    assert await effects(sessions) == []
    assert await runner(sessions).run_next() and not await runner(sessions).run_next()
    assert await effects(sessions) == ["a:0"]


async def test_a_job_moved_while_it_fails_keeps_its_new_time(sessions):
    await schedule(sessions)

    async def handler(session, job):
        moving.append(asyncio.create_task(schedule(sessions, due=FUTURE)))
        await asyncio.sleep(0.5)  # it now waits for this job's lock
        raise RuntimeError

    moving = []
    await runner(sessions, handler).run_next()
    assert await moving[0]
    row = await only_row(sessions)
    assert row.next_attempt_time == FUTURE and row.attempts == 0


async def test_a_job_acts_for_nobody_and_unknown_jobs_stay(sessions):
    actor_var.set(Actor(account_id="ann"))
    actors = []

    async def handler(session, job):
        actors.append(actor_var.get())

    await schedule(sessions)
    async with sessions.begin() as session:
        await jobs.schedule(session, "from-a-newer-version", "a", PAST)
    assert await runner(sessions, handler).run_next() and not await runner(sessions, handler).run_next()
    assert actors == [None]


async def test_a_time_without_a_zone_is_refused(sessions):
    with pytest.raises(ValueError, match="time zone"):
        await schedule(sessions, due=dt.datetime(2026, 12, 23))  # noqa: DTZ001


async def test_prune_deletes_only_finished_jobs(sessions):
    await schedule(sessions, "done")
    await runner(sessions).run_next()
    await schedule(sessions, "waiting")
    async with sessions.begin() as session:
        await jobs.prune(session, FUTURE)
    assert (await only_row(sessions)).key == "waiting"


async def test_cleanup_deletes_old_sent_events_only(sessions, monkeypatch):
    monkeypatch.setattr("circleup_events.cleanup.BATCH", 2)
    audit = events_pb2.AuditRecorded(operation=audit_pb2.AUDIT_OPERATION_ACCOUNT_SUSPENDED)
    table, ids = messaging.outbox, []
    for _ in range(7):
        async with sessions.begin() as session:
            ids.append(await messaging.publish(session, audit))

    async def send(event_id, routing_key, body):
        if event_id == ids[0]:
            raise ConnectionError

    await Relay(messaging, sessions).flush(send)
    async with sessions.begin() as session:
        await session.execute(update(table).where(table.c.event_id.in_(ids[2:])).values(
            publish_time=func.now() - dt.timedelta(days=41)))
    assert await delete_sent_events(messaging, sessions, dt.timedelta(days=40)) == 5, "in several batches"
    async with sessions() as session:
        assert {str(i) for i in (await session.execute(select(table.c.event_id))).scalars()} == set(ids[:2])


async def test_the_workers_run_jobs_and_cleanup_without_a_broker(sessions, tmp_path):
    settings = BrokerSettings(service="identity-svc", host="127.0.0.1", port=1, password="x", tls_dir=tmp_path)
    async with sessions.begin() as session:
        await session.execute(messaging.outbox.insert().values(
            event_id="0" * 32, routing_key="audit.recorded", body=b"", publish_time=PAST - dt.timedelta(days=2)))
    async with event_workers(settings, messaging, sessions, {}, jobs=runner(sessions), keep_sent_events=dt.timedelta(days=1)):
        await schedule(sessions)
        async with asyncio.timeout(10):
            while not await effects(sessions):  # noqa: ASYNC110 - polls a database
                await asyncio.sleep(0.1)
    async with sessions() as session:
        assert await session.scalar(select(func.count()).select_from(messaging.outbox)) == 0
