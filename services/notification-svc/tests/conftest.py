"""Shared fixtures: ``db_session``, ``db_engine``, ``database``, ``pki``, ``world`` and ``fails``.

``world`` is the real service on a real database, called over mTLS, with fakes of Group, Identity and the providers.
Its jobs run only when a test says so. Data is committed, so every test uses its own random accounts and groups.
"""
import datetime as dt
import uuid
from contextlib import contextmanager

import grpc
import pytest
from fakes import FakeGroupService, FakeIdentityService, FakeProvider
from google.protobuf.timestamp_pb2 import Timestamp
from sqlalchemy import delete, select, update

from circleup.group.v1 import group_pb2_grpc
from circleup.identity.v1 import identity_pb2 as i
from circleup.identity.v1 import identity_pb2_grpc
from circleup.notification.v1 import notification_pb2 as m
from circleup.notification.v1 import notification_pb2_grpc
from circleup_db import session_factory
from circleup_events import JobRunner
from circleup_grpc import error_reason, secure_channel
from circleup_grpc.context import actor_var
from circleup_grpc.testing import client_tls, serve, signed_actor
from notification_svc.app import Dependencies
from notification_svc.live import LiveFeed
from notification_svc.models import Delivery, Notification, jobs
from notification_svc.peers import GroupClient, IdentityClient
from notification_svc.providers import Providers
from notification_svc.service import NotificationService
from notification_svc.work import Work

pytest_plugins = ["circleup_db.testing", "circleup_grpc.testing"]


def stamp(value: dt.datetime) -> Timestamp:
    result = Timestamp()
    result.FromDatetime(value)
    return result


def soon(seconds: float = 60) -> Timestamp:
    return stamp(dt.datetime.now(dt.timezone.utc) + dt.timedelta(seconds=seconds))


class World:
    def __init__(self, sessions, group, identity, providers, work, stubs, pki) -> None:
        self.sessions, self.group, self.identity, self.work, self.stubs, self.pki = sessions, group, identity, work, stubs, pki
        self.push: FakeProvider = providers.push
        self.email: FakeProvider = providers.email
        self.sms: FakeProvider = providers.sms
        #: To this service, with the certificate of Event.
        self.event_channel: grpc.aio.Channel | None = None

    def new_account(self, *groups: str) -> str:
        account_id = str(uuid.uuid4())
        self.identity.contacts[account_id] = [
            (i.CONTACT_KIND_EMAIL, f"{account_id}@example.com"),
            (i.CONTACT_KIND_PHONE, f"+91{uuid.UUID(account_id).int % 10**10:010}")]
        for group_id in groups:
            self.group.members.setdefault(group_id, set()).add(account_id)
        return account_id

    async def call(self, account_id: str | None, method: str, request, *, workload: str = "api-gateway"):
        actor = actor_var.set(signed_actor(self.pki, account_id) if account_id else None)
        try:
            return await getattr(self.stubs[workload], method)(request, timeout=30)
        finally:
            actor_var.reset(actor)

    async def notify(self, *accounts: str, workload: str = "event-svc", **values) -> int:
        request = {"deduplication_id": uuid.uuid4().hex, "account_ids": accounts, "kind": m.NOTIFICATION_KIND_EVENT_REMINDER}
        return (await self.call(None, "SendNotification", m.SendNotificationRequest(**(request | values)),
                                workload=workload)).accepted_count

    async def message(self, *, workload: str = "identity-svc", **values) -> None:
        request = {"deduplication_id": uuid.uuid4().hex, "kind": m.NOTIFICATION_KIND_CONTACT_VERIFICATION,
                   "data": {"code": "123456"}}
        await self.call(None, "SendDirectMessage", m.SendDirectMessageRequest(**(request | values)), workload=workload)

    async def register(self, account_id: str, token: str | None = None, platform=m.DEVICE_PLATFORM_ANDROID) -> tuple[str, str]:
        """A device: its ID and its push token."""
        token = token or f"token-{uuid.uuid4().hex}"
        reply = await self.call(account_id, "RegisterDevice", m.RegisterDeviceRequest(platform=platform, push_token=token))
        return reply.device_id, token

    async def prefer(self, account_id: str, *, push=True, email=False, sms=False, muted=(), hide=False) -> m.Preferences:
        return (await self.call(account_id, "UpdatePreferences", m.UpdatePreferencesRequest(preferences=m.Preferences(
            push_enabled=push, email_enabled=email, sms_enabled=sms, muted_kinds=muted, hide_previews=hide)))).preferences

    async def mute(self, account_id: str, group_id: str, muted: bool = True) -> m.Preferences:
        return (await self.call(account_id, "SetGroupMute", m.SetGroupMuteRequest(group_id=group_id, muted=muted))).preferences

    async def listed(self, account_id: str, **values) -> list[m.Notification]:
        return list((await self.call(account_id, "ListNotifications", m.ListNotificationsRequest(**values))).notifications)

    async def run_jobs(self) -> None:
        """Run everything that is due, as a freshly started service would."""
        runner = JobRunner(jobs, self.sessions, self.work.handlers())
        while await runner.run_next():
            pass

    async def later(self, passed: dt.timedelta) -> None:
        """Let time pass for every waiting job, and run those that are due then."""
        table = jobs.table
        async with self.sessions.begin() as session:
            await session.execute(update(table).where(table.c.finish_time.is_(None)).values(
                due_time=table.c.due_time - passed, next_attempt_time=table.c.next_attempt_time - passed))
        await self.run_jobs()

    async def forget_jobs(self) -> None:
        """Jobs that another test left waiting must not run in this one."""
        async with self.sessions.begin() as session:
            await session.execute(delete(jobs.table))

    async def notification(self, account_id: str) -> Notification:
        async with self.sessions() as session:
            return (await session.scalars(select(Notification).where(Notification.account_id == account_id))).one()

    async def deliveries(self, account_id: str) -> dict[str, Delivery]:
        """By channel. For a person with one device at most."""
        async with self.sessions() as session:
            found = (await session.scalars(
                select(Delivery).join(Notification).where(Notification.account_id == account_id))).all()
        assert len({d.channel for d in found}) == len(found)
        return {d.channel: d for d in found}


@pytest.fixture
async def world(db_engine, pki):
    group, identity, sessions = FakeGroupService(), FakeIdentityService(), session_factory(db_engine)
    providers = Providers(FakeProvider(), FakeProvider(), FakeProvider())
    live = LiveFeed(sessions)

    def connect(service, port, workload):
        return secure_channel(service, client_tls(workload, pki), host="127.0.0.1", port=port, retries=False)

    async with (serve("group-svc", [lambda s: group_pb2_grpc.add_GroupServiceServicer_to_server(group, s)], pki) as one,
                serve("identity-svc", [lambda s: identity_pb2_grpc.add_IdentityServiceServicer_to_server(identity, s)],
                      pki) as two,
                connect("group-svc", one, "notification-svc") as to_group,
                connect("identity-svc", two, "notification-svc") as to_identity):
        work = Work(GroupClient(to_group), IdentityClient(to_identity), providers)
        service = NotificationService(Dependencies(sessions, live, providers))
        async with (serve("notification-svc", [
                lambda s: notification_pb2_grpc.add_NotificationServiceServicer_to_server(service, s)], pki) as port,
                    connect("notification-svc", port, "api-gateway") as gateway,
                    connect("notification-svc", port, "event-svc") as event,
                    connect("notification-svc", port, "identity-svc") as from_identity):
            stubs = {name: notification_pb2_grpc.NotificationServiceStub(channel) for name, channel in (
                ("api-gateway", gateway), ("event-svc", event), ("identity-svc", from_identity))}
            made = World(sessions, group, identity, providers, work, stubs, pki)
            made.event_channel = event
            await made.forget_jobs()
            yield made
    await live.close()


@pytest.fixture
def fails():
    """Expect an RPC error with a gRPC status and a CircleUp reason."""

    @contextmanager
    def expect(code: str, reason: str | None = None):
        with pytest.raises(grpc.aio.AioRpcError) as info:
            yield
        assert (info.value.code().name, error_reason(info.value)) == (code, reason or code)

    return expect
