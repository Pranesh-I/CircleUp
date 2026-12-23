"""CU-051: one key, one change, on PostgreSQL with the app role."""
from __future__ import annotations

import asyncio
import datetime as dt

import pytest
from sqlalchemy import Column, Integer, MetaData, Table, Text, create_engine, func, pool, select
from sqlalchemy.ext.asyncio import create_async_engine

from circleup.common.v1 import events_pb2
from circleup_db import session_factory
from circleup_db.idempotency import IdempotencyKeys
from circleup_db.models import NAMING_CONVENTION
from circleup_db.testing import admin_url, disposable_database
from circleup_grpc import Actor, Conflict, Unauthenticated
from circleup_grpc.context import actor_var, idempotency_key_var

metadata = MetaData(schema="expense_svc", naming_convention=NAMING_CONVENTION)
keys = IdempotencyKeys(metadata)
expense = Table("expense", metadata, Column("id", Integer, primary_key=True), Column("payer", Text, nullable=False))
# Any request and response do; the storage does not look inside them.
Request, Response = events_pb2.AccountDeleted, events_pb2.RulesChanged
LUNCH, DINNER = Request(account_id="lunch"), Request(account_id="dinner")


@pytest.fixture
async def sessions():
    with disposable_database("expense_svc", admin_url()) as database:
        owner = create_engine(database.migrator.url, poolclass=pool.NullPool)
        metadata.create_all(owner)
        owner.dispose()
        engine = create_async_engine(database.app.url, poolclass=pool.NullPool)
        yield session_factory(engine)
        await engine.dispose()


async def create(sessions, request=LUNCH, *, key="k1", account="ann", group="g1", fail=None, before_commit=None):
    """What a service does: one transaction, one expense, and the new ID as the response."""
    actor_var.set(Actor(account_id=account) if account else None)
    idempotency_key_var.set(key)
    async with sessions.begin() as session:
        async def change():
            number = await session.scalar(expense.insert().values(payer=account or "").returning(expense.c.id))
            if fail:
                raise fail
            return Response(rules_revision=number)

        response = await keys.run(session, request, Response, change, group_id=group)
        if before_commit:
            await before_commit()
        return response.rules_revision


async def count(sessions, table):
    async with sessions() as session:
        return await session.scalar(select(func.count()).select_from(table))


async def test_the_same_request_returns_the_first_result_and_changes_nothing(sessions):
    first = await create(sessions)
    assert [await create(sessions) for _ in range(3)] == [first] * 3
    assert await count(sessions, expense) == await count(sessions, keys.table) == 1


async def test_a_different_request_with_the_same_key_is_refused(sessions):
    first = await create(sessions)
    with pytest.raises(Conflict) as error:
        await create(sessions, DINNER)
    assert error.value.reason == "IDEMPOTENCY_KEY_REUSED"  # the gateway answers Conflict with 409
    assert await count(sessions, expense) == 1
    assert await create(sessions) == first, "the first result is still there"


@pytest.mark.parametrize("other", [{"key": "k2"}, {"account": "bob"}, {"group": "g2"}])
async def test_a_key_counts_per_account_and_group(sessions, other):
    assert await create(sessions) != await create(sessions, **other)
    assert await count(sessions, expense) == 2


async def test_a_key_counts_per_operation(sessions):
    await create(sessions)
    await create(sessions, events_pb2.AccountDataErased(account_id="lunch"))
    assert await count(sessions, expense) == 2


async def test_of_many_at_once_one_executes_and_all_get_its_result(sessions):
    results = await asyncio.gather(*(asyncio.create_task(create(sessions)) for _ in range(8)))
    assert len(set(results)) == 1 and await count(sessions, expense) == 1


@pytest.mark.parametrize("first_fails", [False, True])
async def test_a_second_call_waits_for_the_first(sessions, first_fails):
    changed, finish = asyncio.Event(), asyncio.Event()

    async def hold():
        changed.set()
        await finish.wait()
        if first_fails:
            raise RuntimeError

    first = asyncio.create_task(create(sessions, before_commit=hold))
    await changed.wait()
    second = asyncio.create_task(create(sessions))
    await asyncio.sleep(0.5)
    assert not second.done(), "the first transaction decides"
    finish.set()
    results = await asyncio.gather(first, second, return_exceptions=True)
    assert isinstance(results[0], RuntimeError) if first_fails else results[0] == results[1]
    assert isinstance(results[1], int) and await count(sessions, expense) == 1


async def test_a_failed_attempt_stores_nothing_and_may_be_repeated(sessions):
    with pytest.raises(RuntimeError):
        await create(sessions, fail=RuntimeError())
    assert await count(sessions, expense) == await count(sessions, keys.table) == 0
    await create(sessions)
    assert await count(sessions, expense) == 1


async def test_a_failed_attempt_stores_nothing_even_if_the_caller_commits(sessions):
    actor_var.set(Actor(account_id="ann"))
    idempotency_key_var.set("k1")
    async with sessions.begin() as session:
        async def change():
            await session.execute(expense.insert().values(payer="ann"))
            raise RuntimeError

        with pytest.raises(RuntimeError):
            await keys.run(session, LUNCH, Response, change)
    assert await count(sessions, expense) == await count(sessions, keys.table) == 0


async def test_without_a_key_every_call_executes(sessions):
    assert await create(sessions, key=None) != await create(sessions, key=None)
    assert await count(sessions, keys.table) == 0


async def test_a_key_needs_an_account(sessions):
    with pytest.raises(Unauthenticated):
        await create(sessions, account=None)
    assert await count(sessions, expense) == 0


async def test_forget_and_prune_delete_only_what_they_should(sessions):
    for account in ("ann", "bob"):
        await create(sessions, account=account)
    async with sessions.begin() as session:
        await keys.prune(session, dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=1))
        await keys.forget(session, "ann")
        assert (await session.execute(select(keys.table.c.account_id))).scalars().all() == ["bob"]
        await keys.prune(session, dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=1))
    assert await count(sessions, keys.table) == 0


def test_the_metadata_needs_a_schema():
    with pytest.raises(ValueError, match="schema"):
        IdempotencyKeys(MetaData())
