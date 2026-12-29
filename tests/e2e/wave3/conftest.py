"""``life``: seven real services over mTLS, each with its own database, that call each other as in production.

Group, Location and Media come from the ``trip`` of Wave 2. Expense, Event, Notification and Call are added here. Fakes:
Identity, LiveKit's server and the push provider. Timed jobs run when a test says so; leases run by themselves.
"""
from __future__ import annotations

import asyncio
import datetime as dt
import importlib.util
import sys
import time
from pathlib import Path

import pytest
from sqlalchemy import delete, func, update
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

from call_svc.models import Call
from call_svc.models import jobs as call_jobs
from call_svc.outbound import Outbound as CallOutbound
from call_svc.permissions import Permissions
from call_svc.service import CallService
from call_svc.service import Dependencies as CallDependencies
from call_svc.upkeep import Upkeep
from circleup.call.v1 import call_pb2 as c
from circleup.call.v1 import call_pb2_grpc
from circleup.event.v1 import event_pb2_grpc
from circleup.expense.v1 import expense_pb2_grpc
from circleup.notification.v1 import notification_pb2 as n
from circleup.notification.v1 import notification_pb2_grpc
from circleup_db import migrate, session_factory
from circleup_db.testing import admin_url, disposable_database
from circleup_events import JobRunner
from circleup_grpc import Unavailable
from circleup_grpc.testing import serve
from event_svc.app import Dependencies as EventDependencies
from event_svc.group import GroupClient as EventGroup
from event_svc.models import jobs as event_jobs
from event_svc.outbound import Outbound as EventOutbound
from event_svc.schedule import Schedule
from event_svc.service import EventService
from expense_svc.app import Dependencies as ExpenseDependencies
from expense_svc.peers import GroupClient as ExpenseGroup
from expense_svc.peers import IdentityClient as ExpenseIdentity
from expense_svc.service import ExpenseService
from notification_svc.app import Dependencies as NotificationDependencies
from notification_svc.live import LiveFeed
from notification_svc.models import jobs as notification_jobs
from notification_svc.peers import GroupClient as NotificationGroup
from notification_svc.peers import IdentityClient as NotificationIdentity
from notification_svc.providers import Providers
from notification_svc.service import NotificationService
from notification_svc.work import Work

pytest_plugins = ["circleup_db.testing", "circleup_grpc.testing"]
HERE = Path(__file__).resolve().parent
SERVICES = HERE.parents[2] / "services"


def load(name: str, file: Path):
    """A helper module by its path. Several services have a ``conftest`` and a ``fakes``, so none may find another's."""
    sys.modules.pop("fakes", None)
    sys.path.insert(0, str(file.parent))
    try:
        spec = importlib.util.spec_from_file_location(name, file)
        module = importlib.util.module_from_spec(spec)
        sys.modules[name] = module
        spec.loader.exec_module(module)
        return module, sys.modules.pop("fakes", None)
    finally:
        sys.path.remove(str(file.parent))


wave2, _ = load("wave2_conftest", HERE.parent / "wave2/conftest.py")
(event, _), (call, call_fakes), (expense, _), (notification, notification_fakes) = (
    load(f"{name}_helpers", SERVICES / f"{name}-svc/tests/conftest.py") for name in ("event", "call", "expense", "notification"))
LIMIT = wave2.LIMIT
databases, storage_env, fails, trip, refuses = wave2.databases, wave2.storage_env, wave2.fails, wave2.trip, wave2.refuses
ADDED = ("event_svc", "call_svc", "expense_svc", "notification_svc")


class StoppableNotification(NotificationService):
    down = False

    async def SendNotification(self, request, context):
        if self.down:
            raise Unavailable("down")
        return await super().SendNotification(request, context)


class StoppableCall(CallService):
    down = False

    async def StartEventCall(self, request, context):
        if self.down:
            raise Unavailable("down")
        return await super().StartEventCall(request, context)


class Life:
    def __init__(self, trip, event, call, expense, notification, services) -> None:
        self.trip, self.event, self.call, self.expense, self.notification = trip, event, call, expense, notification
        self.notification_service, self.call_service = services

    async def new_group(self, members: int = 3, organization_id: str = "") -> tuple[str, list[str]]:
        """An active group whose members each have a phone, with the owner first."""
        group_id, people = await self.trip.new_group(members, organization_id)
        for person in people:
            await self.notification.register(person, f"token-{person}")
        return group_id, people

    async def deliver(self) -> None:
        """Run what is due, in the order in which one service causes work in the next."""
        await self.event.run_jobs()
        await self.call.work()
        await self.notification.run_jobs()

    async def deliver_retries(self) -> None:
        """The same, without waiting for the pause after a failure."""
        for world, jobs in ((self.event, event_jobs), (self.call, call_jobs), (self.notification, notification_jobs)):
            async with world.sessions.begin() as session:
                await session.execute(update(jobs.table).where(
                    jobs.table.c.attempts > 0, jobs.table.c.finish_time.is_(None)).values(next_attempt_time=func.now()))
        await self.deliver()

    def phone(self, account_id: str) -> list[str]:
        """The kinds of push messages on this person's phone, in order."""
        return [m.data["kind"] for m in self.notification.push.to(f"token-{account_id}")]

    async def list_of(self, account_id: str) -> list[str]:
        """The kinds in this person's list in the app, newest first."""
        listed = await self.notification.listed(account_id)
        return [n.NotificationKind.Name(x.kind).removeprefix("NOTIFICATION_KIND_") for x in listed]

    async def start_call(self, account_id: str, group_id: str, *others: str) -> c.Call:
        """A call with everybody named connected to it."""
        made = await self.call.start(account_id, group_id)
        for person in (account_id, *others):
            await self.call.enter(person, made)
        assert self.call.livekit.people(made.call_id) == {account_id, *others}
        return made

    async def out_of_call(self, call_id: str, account_id: str) -> float:
        """When this person is no longer in LiveKit's room."""
        await self.call.until(lambda: account_id not in self.call.livekit.people(call_id), LIMIT + 3)
        return time.monotonic()


@pytest.fixture(scope="session")
def added_databases():
    contexts = [disposable_database(package, admin_url()) for package in ADDED]
    created = {}
    try:
        for package, context in zip(ADDED, contexts, strict=True):
            created[package] = context.__enter__()
            migrate.upgrade(package, created[package].migrator)
        yield created
    finally:
        for package, context in zip(ADDED, contexts, strict=True):
            if package in created:
                context.__exit__(None, None, None)


@pytest.fixture
async def life(trip, added_databases, pki):
    engines = {package: create_async_engine(d.app.url, poolclass=NullPool) for package, d in added_databases.items()}
    sessions = {package: session_factory(engine) for package, engine in engines.items()}
    # What an earlier test left waiting must not run in this one.
    for package, tables in (("event_svc", [event_jobs.table]), ("notification_svc", [notification_jobs.table]),
                            ("call_svc", [Call.__table__, call_jobs.table])):
        async with sessions[package].begin() as session:
            for table in tables:
                await session.execute(delete(table))
    connect, push = trip.connect, notification_fakes.FakeProvider()
    providers, live, livekit = Providers(push=push), LiveFeed(sessions["notification_svc"]), call_fakes.FakeLiveKit()

    def group(workload):
        return connect("group-svc", trip.group_port, workload)

    def identity(workload):
        return connect("identity-svc", trip.identity_port, workload)

    async with (group("notification-svc") as g1, identity("notification-svc") as i1, group("call-svc") as g2,
                group("event-svc") as g3, group("expense-svc") as g4, identity("expense-svc") as i4):
        notifying = StoppableNotification(NotificationDependencies(sessions["notification_svc"], live, providers))
        async with (serve("notification-svc", [
                lambda s: notification_pb2_grpc.add_NotificationServiceServicer_to_server(notifying, s)], pki) as note_port,
                    connect("notification-svc", note_port, "call-svc") as call_to_note,
                    connect("notification-svc", note_port, "event-svc") as event_to_note,
                    connect("notification-svc", note_port, "api-gateway") as to_note):
            permissions = Permissions(g2)
            upkeep = Upkeep(sessions["call_svc"], livekit, permissions)
            calls = CallDependencies(sessions["call_svc"], permissions, livekit, upkeep, dt.timedelta(seconds=45))
            calling = StoppableCall(calls)
            async with (serve("call-svc", [lambda s: call_pb2_grpc.add_CallServiceServicer_to_server(calling, s)],
                              pki) as call_port,
                        connect("call-svc", call_port, "event-svc") as event_to_call,
                        connect("call-svc", call_port, "api-gateway") as to_call):
                group_of_event, outbound = EventGroup(g3), EventOutbound(event_to_note, event_to_call)
                events = EventService(EventDependencies(sessions["event_svc"], group_of_event, outbound))
                money = ExpenseService(ExpenseDependencies(sessions["expense_svc"], ExpenseGroup(g4), ExpenseIdentity(i4)))
                async with (serve("event-svc", [lambda s: event_pb2_grpc.add_EventServiceServicer_to_server(events, s)],
                                  pki) as event_port,
                            serve("expense-svc", [lambda s: expense_pb2_grpc.add_ExpenseServiceServicer_to_server(money, s)],
                                  pki) as expense_port,
                            connect("event-svc", event_port, "api-gateway") as to_event,
                            connect("expense-svc", expense_port, "api-gateway") as to_expense, upkeep.running()):
                    yield Life(
                        trip,
                        event.World(sessions["event_svc"], None, None, None, event_pb2_grpc.EventServiceStub(to_event), pki,
                                    {**outbound.handlers(), **Schedule(group_of_event, outbound).handlers()}),
                        call.World(calls, None, None, livekit,
                                   JobRunner(call_jobs, sessions["call_svc"], CallOutbound(call_to_note).handlers()),
                                   call_port, call_pb2_grpc.CallServiceStub(to_call), pki, connect),
                        expense.World(sessions["expense_svc"], None, None, expense_pb2_grpc.ExpenseServiceStub(to_expense), pki),
                        notification.World(sessions["notification_svc"], None, None, providers,
                                           Work(NotificationGroup(g1), NotificationIdentity(i1), providers),
                                           {"api-gateway": notification_pb2_grpc.NotificationServiceStub(to_note)}, pki),
                        (notifying, calling))
                await asyncio.wait_for(upkeep.settle(), 10)
    await live.close()
    for engine in engines.values():
        await engine.dispose()
