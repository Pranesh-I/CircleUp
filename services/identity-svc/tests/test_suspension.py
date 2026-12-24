"""CU-062: only platform administrators suspend, and a suspension ends the person's sharing and calls everywhere."""
from __future__ import annotations

import asyncio
import uuid

import pytest
from sqlalchemy import delete, func, select, update

from circleup.call.v1 import call_pb2, call_pb2_grpc
from circleup.identity.v1 import identity_pb2 as pb
from circleup.location.v1 import location_pb2, location_pb2_grpc
from circleup_events import JobRunner
from circleup_grpc import Unavailable, secure_channel
from circleup_grpc.context import actor_var, idempotency_key_var
from circleup_grpc.testing import client_tls, serve
from identity_svc.models import Account, jobs
from identity_svc.revocations import Revocations


class Fake:
    """Location and Call are not built yet. This records what they are asked and can fail."""

    def __init__(self):
        self.down, self.asked = False, []

    def revoke(self, request):
        assert actor_var.get() is None, "a stored request acts for nobody"
        self.asked.append((request.group_id, request.account_id, request.reason, idempotency_key_var.get()))
        if self.down:
            raise Unavailable("down")


class FakeLocation(Fake, location_pb2_grpc.LocationServiceServicer):
    async def RevokeSharing(self, request, context):
        self.revoke(request)
        return location_pb2.RevokeSharingResponse()


class FakeCall(Fake, call_pb2_grpc.CallServiceServicer):
    async def RevokeParticipants(self, request, context):
        self.revoke(request)
        return call_pb2.RevokeParticipantsResponse()


@pytest.fixture
async def others(world, pki):
    """(Location, Call, a function that runs the waiting requests once), over mTLS."""
    async with world.sessions.begin() as session:
        await session.execute(delete(jobs.table))
    location, call = FakeLocation(), FakeCall()
    add = [lambda s: location_pb2_grpc.add_LocationServiceServicer_to_server(location, s)]
    add_call = [lambda s: call_pb2_grpc.add_CallServiceServicer_to_server(call, s)]
    tls = client_tls("identity-svc", pki)
    async with (serve("location-svc", add, pki) as location_port, serve("call-svc", add_call, pki) as call_port,
                secure_channel("location-svc", tls, host="127.0.0.1", port=location_port, retries=False) as to_location,
                secure_channel("call-svc", tls, host="127.0.0.1", port=call_port, retries=False) as to_call):

        async def run():
            async with world.sessions.begin() as session:
                await session.execute(update(jobs.table).where(jobs.table.c.finish_time.is_(None)).values(
                    next_attempt_time=func.now()))
            # A new runner each time, as after a restart.
            runner = JobRunner(jobs, world.sessions, Revocations(to_location, to_call).handlers())
            while await runner.run_next():
                pass

        yield location, call, lambda: asyncio.create_task(run())


async def stored(world) -> list:
    async with world.sessions() as session:
        return list(await session.execute(select(jobs.table).order_by(jobs.table.c.name)))


async def status(world, account) -> str:
    async with world.sessions() as session:
        return await session.scalar(select(Account.status).where(Account.id == uuid.UUID(account)))


async def test_only_platform_administrators_suspend_and_reinstate(world, others):
    member, suspended = await world.account(), await world.account(status="SUSPENDED")
    admin = await world.account()
    await world.organization(admins=[admin], members=[member, suspended])
    ended = await world.account(platform_admin=True, status="SUSPENDED")
    for actor, reason in ((admin, "PERMISSION_DENIED"), (member, "PERMISSION_DENIED"), (ended, "ACCOUNT_NOT_ACTIVE")):
        assert await world.refused("SuspendAccount", actor, account_id=member, reason="x") == reason
        assert await world.refused("ReinstateAccount", actor, account_id=suspended, reason="x") == reason
    assert (await status(world, member), await status(world, suspended), await stored(world)) == ("ACTIVE", "SUSPENDED", [])


async def test_a_suspension_is_sent_until_both_services_accept_it(world, others):
    location, call, run = others
    admin, target = await world.account(platform_admin=True), await world.account()
    location.down = True
    for _ in range(2):
        await world.call("SuspendAccount", admin, account_id=target, reason="Harassment by somebody")
    waiting = await stored(world)
    assert [j.name for j in waiting] == ["revoke_participants", "revoke_sharing"], "once, although it was repeated"
    assert "Harassment" not in str(waiting), "the administrator's text stays in the audit log"
    await run()
    await run()
    assert (len(location.asked), len(call.asked)) == (2, 1), "Call did not wait for Location"
    location.down = False
    await run()
    await run()
    keys = {j.name: str(j.job_id) for j in waiting}
    assert location.asked == [("", target, "ACCOUNT_SUSPENDED", keys["revoke_sharing"])] * 3
    assert call.asked == [("", target, "ACCOUNT_SUSPENDED", keys["revoke_participants"])]


async def test_every_suspension_has_its_own_requests_and_a_reinstatement_has_none(world, others):
    location, _, run = others
    admin, target = await world.account(platform_admin=True), await world.account()
    await world.call("SuspendAccount", admin, account_id=target, reason="x")
    await run()
    await world.call("ReinstateAccount", admin, account_id=target, reason="x")
    assert len(await stored(world)) == 2
    reply = await world.call("SuspendAccount", admin, account_id=target, reason="x")
    assert reply.account.status == pb.ACCOUNT_STATUS_SUSPENDED
    await run()
    assert len(location.asked) == 2


async def test_suspension_and_requests_commit_together(world, others, monkeypatch):
    admin, target = await world.account(platform_admin=True), await world.account()

    async def broken(*_):
        raise RuntimeError("full")

    for name in ("identity_svc.profiles.revoke_everywhere", "identity_svc.profiles.audit"):
        with monkeypatch.context() as patch:
            patch.setattr(name, broken)
            assert await world.refused("SuspendAccount", admin, account_id=target, reason="x") == "INTERNAL"
        assert await status(world, target) == "ACTIVE" and await stored(world) == [] and await world.audits() == []
