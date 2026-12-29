"""Call and the real Notification service together: two servers, two databases, mTLS (CU-103).

The other tests use a fake of Notification. This file proves that the real one accepts what Call sends, and delivers it.
"""
from __future__ import annotations

import datetime as dt
import uuid

import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

from call_svc.models import jobs as call_jobs
from call_svc.outbound import Outbound
from circleup.call.v1 import call_pb2 as c
from circleup.group.v1 import group_pb2_grpc
from circleup.identity.v1 import identity_pb2 as i
from circleup.identity.v1 import identity_pb2_grpc
from circleup.notification.v1 import notification_pb2 as n
from circleup.notification.v1 import notification_pb2_grpc
from circleup_db import migrate, session_factory
from circleup_db.testing import admin_url, disposable_database
from circleup_events import JobRunner
from circleup_grpc import secure_channel
from circleup_grpc.context import actor_var
from circleup_grpc.testing import client_tls, serve, signed_actor
from notification_svc.app import Dependencies
from notification_svc.live import LiveFeed
from notification_svc.models import jobs as notification_jobs
from notification_svc.peers import GroupClient, IdentityClient
from notification_svc.providers import Outgoing, Providers
from notification_svc.service import NotificationService
from notification_svc.work import Work


@pytest.fixture(scope="session")
def notification_database():
    with disposable_database("notification_svc", admin_url()) as created:
        migrate.upgrade("notification_svc", created.migrator)
        yield created


class Phones:
    """A push provider that delivers everything."""

    def __init__(self) -> None:
        self.received: list[Outgoing] = []

    async def send(self, message: Outgoing) -> str:
        self.received.append(message)
        return "ref"

    def of(self, account_id: str) -> list[tuple[str, dict[str, str]]]:
        """What rang or stopped on this person's phone, without the notification's own ID."""
        return [(m.data["kind"], {k: v for k, v in m.data.items() if k not in ("kind", "notification_id")})
                for m in self.received if m.address == f"token-{account_id}"]


class Names(identity_pb2_grpc.IdentityServiceServicer):
    async def GetProfilesForService(self, request, context):
        return i.GetProfilesForServiceResponse(profiles=[
            i.Profile(account_id=account, display_name=f"Name of {account}") for account in request.account_ids])


class Both:
    def __init__(self, world, phones: Phones, runner: JobRunner, stub) -> None:
        self.world, self.phones, self._runner, self._stub = world, phones, runner, stub

    async def ask(self, account_id: str, method: str, request):
        token = actor_var.set(signed_actor(self.world.pki, account_id))
        try:
            return await getattr(self._stub, method)(request)
        finally:
            actor_var.reset(token)

    async def group_with_phones(self) -> tuple[str, list[str]]:
        group_id, people = self.world.group_of()
        for person in people:
            await self.ask(person, "RegisterDevice", n.RegisterDeviceRequest(
                platform=n.DEVICE_PLATFORM_ANDROID, push_token=f"token-{person}"))
        return group_id, people

    async def deliver(self) -> None:
        """Call sends what is due, then Notification does."""
        await self.world.work()
        while await self._runner.run_next():
            pass


@pytest.fixture
async def both(world, notification_database, pki):
    engine = create_async_engine(notification_database.app.url, poolclass=NullPool)
    sessions, phones = session_factory(engine), Phones()
    live, providers = LiveFeed(sessions), Providers(push=phones)

    def connect(service, port, workload):
        return secure_channel(service, client_tls(workload, pki), host="127.0.0.1", port=port, retries=False)

    service = NotificationService(Dependencies(sessions, live, providers))
    async with (
        serve("group-svc", [lambda s: group_pb2_grpc.add_GroupServiceServicer_to_server(world.group, s)], pki) as group_port,
        serve("notification-svc", [lambda s: notification_pb2_grpc.add_NotificationServiceServicer_to_server(service, s)],
              pki) as port,
        serve("identity-svc", [lambda s: identity_pb2_grpc.add_IdentityServiceServicer_to_server(Names(), s)],
              pki) as identity_port,
        connect("group-svc", group_port, "notification-svc") as to_group,
        connect("identity-svc", identity_port, "notification-svc") as to_identity,
        connect("notification-svc", port, "call-svc") as from_call,
        connect("notification-svc", port, "api-gateway") as gateway,
    ):
        world.runner = JobRunner(call_jobs, world.sessions, Outbound(from_call).handlers())
        work = Work(GroupClient(to_group), IdentityClient(to_identity), providers)
        yield Both(world, phones, JobRunner(notification_jobs, sessions, work.handlers()),
                   notification_pb2_grpc.NotificationServiceStub(gateway))
    await live.close()
    await engine.dispose()


async def test_a_call_rings_the_others_and_stops_when_its_starter_cancels_it(both):
    group_id, [ann, ben, cem] = await both.group_with_phones()
    call = await both.world.start(ann, group_id)
    await both.deliver()
    data = {"group_id": group_id, "call_id": call.call_id, "call_kind": "VIDEO"}
    ringing = ("INCOMING_CALL", {**data, "group_name": "Weekend trip", "caller_name": f"Name of {ann}"})
    ring_until = (await both.world.row(call)).ring_until
    assert both.phones.of(ben) == both.phones.of(cem) == [ringing] and not both.phones.of(ann)
    assert {m.expire_time for m in both.phones.received} == {ring_until}
    [listed] = (await both.ask(ben, "ListNotifications", n.ListNotificationsRequest())).notifications
    assert listed.kind == n.NOTIFICATION_KIND_INCOMING_CALL and dict(listed.data) == data

    await both.world.end(ann, call)
    await both.deliver()
    assert both.phones.of(ben) == both.phones.of(cem) == [ringing, ("CALL_ENDED", data)]
    assert not both.phones.of(ann)


async def test_a_missed_call_ends_only_for_those_who_did_not_answer(both):
    group_id, [ann, ben, cem] = await both.group_with_phones()
    call = await both.world.start(ann, group_id)
    await both.deliver()
    await both.world.decline(cem, call)
    now = dt.datetime.now(dt.UTC)
    await both.world.change(call, start_time=now - dt.timedelta(seconds=50), ring_until=now - dt.timedelta(seconds=1),
                            end_deadline=now + dt.timedelta(minutes=30))
    await both.world.sweep()
    assert (await both.world.row(call)).end_reason == "NO_ANSWER"
    await both.deliver()
    assert [kind for kind, _ in both.phones.of(ben)] == ["INCOMING_CALL", "CALL_ENDED"]
    assert [kind for kind, _ in both.phones.of(cem)] == ["INCOMING_CALL"]


async def test_a_call_of_an_event_rings_everybody_and_names_the_event(both, caller):
    group_id, people = await both.group_with_phones()
    event_id = str(uuid.uuid4())
    async with caller("event-svc") as stub:
        request = c.StartEventCallRequest(group_id=group_id, event_id=event_id, account_id=people[0],
                                          kind=c.CALL_KIND_AUDIO, trigger_id=str(uuid.uuid4()))
        call = (await stub.StartEventCall(request)).call
        await both.deliver()
        await stub.StartEventCall(request)
        await both.deliver()
    data = {"group_id": group_id, "call_id": call.call_id, "call_kind": "AUDIO", "event_id": event_id,
            "group_name": "Weekend trip"}  # an event calls, not a person
    assert [both.phones.of(person) for person in people] == [[("INCOMING_CALL", data)]] * 3


async def test_a_request_whose_answer_got_lost_does_not_ring_twice(both):
    group_id, [ann, ben, _] = await both.group_with_phones()
    await both.world.start(ann, group_id)
    await both.deliver()
    async with both.world.sessions.begin() as session:  # Call did not hear that Notification accepted it
        await session.execute(update(call_jobs.table).values(finish_time=None, next_attempt_time=dt.datetime.now(dt.UTC)))
    await both.deliver()
    assert [kind for kind, _ in both.phones.of(ben)] == ["INCOMING_CALL"]
