"""CU-056: removing and leaving, and the stored requests that end the person's sharing and calls."""
from __future__ import annotations

import asyncio
import datetime as dt
import uuid

import pytest
from sqlalchemy import func, select
from test_invitations import outcomes, set_group

from circleup.common.v1 import actions_pb2
from circleup.group.v1 import group_pb2 as g
from circleup.identity.v1 import identity_pb2 as i
from circleup_events import JobRunner
from group_svc.models import Membership, jobs


def leave(world, account_id, group_id):
    return world.call(account_id, "LeaveGroup", g.LeaveGroupRequest(group_id=group_id))


async def stays(world, group_id, account_id) -> list[Membership]:
    async with world.sessions() as session:
        return list(await session.scalars(select(Membership).where(
            Membership.group_id == uuid.UUID(group_id), Membership.account_id == account_id).order_by(Membership.join_time)))


async def requests(world, group_id) -> list:
    async with world.sessions() as session:
        return list(await session.execute(select(jobs.table).where(
            jobs.table.c.payload["group_id"].astext == group_id).order_by(jobs.table.c.name)))


async def allowed(caller, account_id, group_id) -> bool:
    async with caller("call-svc") as stub:
        return (await stub.Authorize(g.AuthorizeRequest(
            account_id=account_id, group_id=group_id, action=actions_pb2.ACTION_CALL_JOIN))).allowed


@pytest.mark.parametrize("how", ["removed", "left"])
async def test_the_end_of_a_membership_stores_its_requests_and_updates_the_group(world, caller, how):
    group_id, (owner, ann, _) = await world.group_of(3)
    before = await world.get(owner, group_id)
    assert await allowed(caller, ann, group_id)
    await (world.remove(owner, group_id, ann) if how == "removed" else leave(world, ann, group_id))
    after = await world.get(owner, group_id)
    assert (after.member_count, after.version, after.status) == (2, before.version + 1, g.GROUP_STATUS_ACTIVE)
    assert not await allowed(caller, ann, group_id), "refused from the next decision on"
    stay, = await stays(world, group_id, ann)
    stored = await requests(world, group_id)
    assert stay.end_time is not None and [j.name for j in stored] == ["revoke_participants", "revoke_sharing"]
    assert all(j.key == str(stay.membership_id) and j.due_time <= dt.datetime.now(dt.timezone.utc) for j in stored)
    await world.work()
    for service in (world.location, world.calls):
        assert service.about(group_id) == [(ann, f"MEMBER_{how.upper()}")]


async def test_each_request_is_repeated_until_its_service_accepts_it(world):
    group_id, (owner, ann, _) = await world.group_of(3)
    world.location.down = True
    await world.remove(owner, group_id, ann)
    await world.work()
    await world.work()
    assert (len(world.location.about(group_id)), len(world.calls.about(group_id))) == (2, 1), "Call did not wait for Location"
    world.location.down = False
    await world.work()
    await world.work()
    mine = [asked for asked in world.location.asked if asked[0] == group_id]
    sharing = next(j for j in await requests(world, group_id) if j.name == "revoke_sharing")
    assert len(mine) == 3 and {key for *_, key in mine} == {str(sharing.job_id)}
    assert sharing.finish_time is not None and len(world.calls.about(group_id)) == 1


async def test_a_worker_sends_at_once_and_resumes_after_a_restart(world):
    """The real background worker, not a manual run."""
    async def until(condition):
        async with asyncio.timeout(15):
            while not condition():
                await asyncio.sleep(0.05)

    async def worker():
        return asyncio.create_task(JobRunner(jobs, world.sessions, world.outbound.handlers()).run())

    await world.work()  # nothing of another test is waiting
    group_id, (owner, ann, ben, _) = await world.group_of(4)
    running = await worker()
    await world.remove(owner, group_id, ann)
    async with asyncio.timeout(15):  # saved as done, or the next worker rightly sends it again
        while not all(job.finish_time for job in await requests(world, group_id)):
            await asyncio.sleep(0.05)
    running.cancel()
    await asyncio.gather(running, return_exceptions=True)
    await world.remove(owner, group_id, ben)  # the process stops before it could send
    assert len(world.location.about(group_id)) == 1
    running = await worker()
    await until(lambda: len(world.location.about(group_id)) == 2 == len(world.calls.about(group_id)))
    running.cancel()
    await asyncio.gather(running, return_exceptions=True)


async def test_removal_and_requests_commit_together(world, fails, monkeypatch):
    group_id, (owner, ann, ben) = await world.group_of(3)

    async def broken(*_, **__):
        raise RuntimeError("no job")

    monkeypatch.setattr("group_svc.outbound.revoke", broken)
    for call in (world.remove(owner, group_id, ann), leave(world, ben, group_id)):
        with fails("INTERNAL"):
            await call
    assert (await world.get(owner, group_id)).member_count == 3 and await requests(world, group_id) == []


async def test_falling_below_the_minimum_ends_everybodys_sessions(world):
    group_id, (owner, ann) = await world.group_of(2)
    await leave(world, ann, group_id)
    assert (await world.get(owner, group_id)).status == g.GROUP_STATUS_RESTRICTED
    await world.work()
    for service in (world.location, world.calls):
        assert service.about(group_id) == [("", "GROUP_NOT_ACTIVE"), (ann, "MEMBER_LEFT")]


async def test_leaving_always_works(world):
    group_id, (owner, ann, ben, eve) = await world.group_of(4)
    world.identity.down = True
    await leave(world, ann, group_id)
    world.identity.people[ben].status = i.ACCOUNT_STATUS_SUSPENDED
    await leave(world, ben, group_id)
    await set_group(world, group_id, suspend_time=func.now())
    await leave(world, eve, group_id)
    for person in (ann, ben, eve):
        assert (await stays(world, group_id, person))[0].end_time is not None


async def test_leaving_twice_changes_nothing_and_strangers_learn_nothing(world, fails):
    group_id, (owner, ann, _) = await world.group_of(3)
    assert await outcomes(leave(world, ann, group_id), leave(world, ann, group_id)) == ["", ""]
    version = (await world.get(owner, group_id)).version
    await leave(world, ann, group_id)
    assert (await world.get(owner, group_id)).version == version and len(await requests(world, group_id)) == 2
    for unknown in (group_id, str(uuid.uuid4()), "nonsense"):
        with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
            await leave(world, world.person(), unknown)


async def test_the_owner_transfers_first(world, fails):
    group_id, (owner, _) = await world.group_of(2)
    with fails("FAILED_PRECONDITION", "OWNER_MUST_TRANSFER"):
        await leave(world, owner, group_id)


async def test_a_second_stay_has_its_own_requests(world):
    group_id, (owner, ann, _) = await world.group_of(3)
    await leave(world, ann, group_id)
    await world.work()
    await world.accept(ann, await world.invite(owner, group_id))
    await leave(world, ann, group_id)
    await world.work()
    assert world.location.about(group_id) == [(ann, "MEMBER_LEFT")] * 2
