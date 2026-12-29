"""Event and the real Group service together: two servers, two databases, mTLS, and only Identity is a fake (CU-106).

The other tests use a fake of Group. This file proves that the real one agrees with it.
"""
from __future__ import annotations

import uuid

import pytest
from conftest import CHANGED, REMINDER, STARTED, World, ahead
from fakes import FakeCall, FakeNotification
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

from circleup.call.v1 import call_pb2_grpc
from circleup.event.v1 import event_pb2 as e
from circleup.event.v1 import event_pb2_grpc
from circleup.group.v1 import group_pb2 as g
from circleup.group.v1 import group_pb2_grpc
from circleup.identity.v1 import identity_pb2 as i
from circleup.identity.v1 import identity_pb2_grpc
from circleup.notification.v1 import notification_pb2_grpc
from circleup_db import migrate, session_factory
from circleup_db.testing import admin_url, disposable_database
from circleup_grpc import NotFound, Unavailable, secure_channel
from circleup_grpc.context import actor_var
from circleup_grpc.testing import client_tls, serve, signed_actor
from event_svc.app import Dependencies
from event_svc.group import GroupClient
from event_svc.outbound import Outbound
from event_svc.schedule import Schedule
from event_svc.service import EventService
from group_svc.app import Dependencies as GroupDependencies
from group_svc.identity import IdentityClient
from group_svc.rules import StoredRules
from group_svc.service import GroupService


@pytest.fixture(scope="session")
def group_database():
    with disposable_database("group_svc", admin_url()) as created:
        migrate.upgrade("group_svc", created.migrator)
        yield created


class People(identity_pb2_grpc.IdentityServiceServicer):
    """A fake Identity: active adults."""

    def __init__(self) -> None:
        self.accounts: set[str] = set()
        self.down = False

    def new(self) -> str:
        account_id = str(uuid.uuid4())
        self.accounts.add(account_id)
        return account_id

    async def CheckEligibility(self, request, context):
        if self.down:
            raise Unavailable("down")
        if request.account_id not in self.accounts:
            raise NotFound("No such account")
        return i.CheckEligibilityResponse(age_eligible=True, contact_verified=True, status=i.ACCOUNT_STATUS_ACTIVE, region="IN",
                                          platform_role=i.PLATFORM_ROLE_NONE)


class Both:
    def __init__(self, event: World, people: People, group_stub, pki) -> None:
        self.event, self.people, self._stub, self._pki = event, people, group_stub, pki

    async def group(self, account_id: str, method: str, request):
        token = actor_var.set(signed_actor(self._pki, account_id))
        try:
            return await getattr(self._stub, method)(request)
        finally:
            actor_var.reset(token)

    async def new_group(self, members: int) -> tuple[str, list[str]]:
        """An active group, and its members with the owner first."""
        people = [self.people.new() for _ in range(members)]
        group_id = (await self.group(people[0], "CreateGroup", g.CreateGroupRequest(name="Trip"))).group.group_id
        for person in people[1:]:
            invitation = await self.group(people[0], "CreateInvitation", g.CreateInvitationRequest(
                group_id=group_id, channel=g.INVITATION_CHANNEL_LINK))
            await self.group(person, "AcceptInvitation", g.AcceptInvitationRequest(token=invitation.token))
        return group_id, people


@pytest.fixture
async def both(db_engine, group_database, pki):
    people, notification, call, sessions = People(), FakeNotification(), FakeCall(), session_factory(db_engine)
    engine = create_async_engine(group_database.app.url, poolclass=NullPool)

    def connect(service, port, workload="event-svc"):
        return secure_channel(service, client_tls(workload, pki), host="127.0.0.1", port=port, retries=False)

    async with (
        serve("identity-svc", [lambda s: identity_pb2_grpc.add_IdentityServiceServicer_to_server(people, s)], pki) as one,
        serve("notification-svc", [lambda s: notification_pb2_grpc.add_NotificationServiceServicer_to_server(notification, s)],
              pki) as two,
        serve("call-svc", [lambda s: call_pb2_grpc.add_CallServiceServicer_to_server(call, s)], pki) as three,
        connect("identity-svc", one, "group-svc") as to_identity,
        connect("notification-svc", two) as to_notification, connect("call-svc", three) as to_call,
    ):
        group = GroupService(GroupDependencies(session_factory(engine), IdentityClient(to_identity), StoredRules()))
        async with (serve("group-svc", [lambda s: group_pb2_grpc.add_GroupServiceServicer_to_server(group, s)], pki) as four,
                    connect("group-svc", four) as to_group, connect("group-svc", four, "api-gateway") as gateway):
            client, outbound = GroupClient(to_group), Outbound(to_notification, to_call)
            deps = Dependencies(sessions, client, outbound)
            async with (serve("event-svc", [lambda s: event_pb2_grpc.add_EventServiceServicer_to_server(EventService(deps), s)],
                              pki) as five, connect("event-svc", five, "api-gateway") as channel):
                world = World(sessions, None, notification, call, event_pb2_grpc.EventServiceStub(channel), pki,
                              {**outbound.handlers(), **Schedule(client, outbound).handlers()})
                yield Both(world, people, group_pb2_grpc.GroupServiceStub(gateway), pki)
    await engine.dispose()


async def test_the_way_of_an_event_with_the_real_permissions(both, fails):
    world = both.event
    group_id, (owner, creator, member) = await both.new_group(3)
    event = await world.create(creator, group_id, start_action=e.START_ACTION_CALL, reminder_minutes_before=[60])
    await world.answer(member, event, "YES")
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await world.get(both.people.new(), event)
    with fails("PERMISSION_DENIED", "PERMISSION_DENIED"):
        await world.cancel(member, event)
    event = await world.change(owner, event, start_time=ahead(days=3))
    await world.run_jobs()
    await world.pass_time(event, days=2, hours=23, minutes=1)
    await world.run_jobs()
    assert world.told(event, CHANGED) == world.told(event, REMINDER) == [sorted([creator, member])]
    both.people.down = True
    for action in (world.get(owner, event), world.answer(member, event, "NO")):
        with fails("UNAVAILABLE"):
            await action
    both.people.down = False
    # The creator leaves before the event: nobody is called in their name.
    await both.group(creator, "LeaveGroup", g.LeaveGroupRequest(group_id=group_id))
    await world.pass_time(event, hours=1)
    await world.run_jobs()
    assert world.calls.asked == [] and world.told(event, STARTED) == [sorted([owner, member])]


async def test_a_restricted_group_only_cancels(both, fails):
    world = both.event
    group_id, (owner, member) = await both.new_group(2)
    event = await world.create(member, group_id)
    await both.group(owner, "RemoveMember", g.RemoveMemberRequest(group_id=group_id, account_id=member))
    for action in (world.change(owner, event, title="x"), world.trigger(owner, event, e.START_ACTION_NOTIFY),
                   world.answer(owner, event, "YES"), world.create(owner, group_id)):
        with fails("FAILED_PRECONDITION", "GROUP_NOT_ACTIVE"):
            await action
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await world.cancel(member, event)
    assert (await world.cancel(owner, event)).status == e.EVENT_STATUS_CANCELLED
