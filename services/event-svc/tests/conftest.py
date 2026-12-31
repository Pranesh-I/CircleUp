"""Shared fixtures: ``db_session``, ``db_engine``, ``database``, ``pki``, ``world`` and ``fails``.

``world`` is the real service on a real database, called over mTLS, with fakes of Group, Notification and Call. Its
data is committed, so every test uses its own random group and accounts, and its own events.
"""
import datetime as dt
import uuid
from contextlib import contextmanager

import grpc
import pytest
from fakes import FakeCall, FakeGroup, FakeGroupService, FakeNotification
from sqlalchemy import func, select, update

from circleup.call.v1 import call_pb2_grpc
from circleup.event.v1 import event_pb2 as e
from circleup.event.v1 import event_pb2_grpc
from circleup.group.v1 import group_pb2_grpc
from circleup.notification.v1 import notification_pb2 as n
from circleup.notification.v1 import notification_pb2_grpc
from circleup_db import session_factory
from circleup_events import JobRunner
from circleup_grpc import error_reason, secure_channel
from circleup_grpc.context import actor_var, idempotency_key_var
from circleup_grpc.testing import client_tls, serve, signed_actor
from event_svc.app import Dependencies
from event_svc.group import GroupClient
from event_svc.models import Event, EventCall, jobs
from event_svc.outbound import Outbound
from event_svc.schedule import Schedule
from event_svc.service import EventService
from event_svc.store import stamp

pytest_plugins = ["circleup_db.testing", "circleup_grpc.testing"]

CHANGED, REMINDER, STARTED = (n.NOTIFICATION_KIND_EVENT_CHANGED, n.NOTIFICATION_KIND_EVENT_REMINDER,
                              n.NOTIFICATION_KIND_EVENT_STARTED)


def ahead(**delta) -> dt.datetime:
    """A whole second from now on."""
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0) + dt.timedelta(**delta)


class World:
    def __init__(self, sessions, group, notification, call, stub, pki, handlers) -> None:
        self.sessions, self.group, self.notification, self.calls = sessions, group, notification, call
        self.stub, self.pki, self.handlers = stub, pki, handlers

    def new_group(self, members: int = 3) -> tuple[str, list[str]]:
        """A group, and its members with the owner first."""
        group_id, people = str(uuid.uuid4()), [str(uuid.uuid4()) for _ in range(members)]
        self.group.groups[group_id] = FakeGroup(people[0], list(people))
        return group_id, people

    async def call(self, account_id: str | None, method: str, request, key: str | None = None):
        """Call as the gateway, on behalf of ``account_id``."""
        actor = actor_var.set(signed_actor(self.pki, account_id) if account_id else None)
        idempotency = idempotency_key_var.set(key)
        try:
            return await getattr(self.stub, method)(request, timeout=30)
        finally:
            idempotency_key_var.reset(idempotency)
            actor_var.reset(actor)

    def request(self, group_id: str, **values) -> e.CreateEventRequest:
        return e.CreateEventRequest(**({"group_id": group_id, "title": "Dinner", "start_time": ahead(days=2),
                                        "time_zone": "Asia/Kolkata", "start_action": e.START_ACTION_NOTIFY} | values))

    async def create(self, account_id: str, group_id: str, key: str | None = None, **values) -> e.Event:
        return (await self.call(account_id, "CreateEvent", self.request(group_id, **values), key)).event

    async def get(self, account_id: str, event: e.Event) -> e.Event:
        return (await self.call(account_id, "GetEvent",
                                e.GetEventRequest(group_id=event.group_id, event_id=event.event_id))).event

    async def change(self, account_id: str, event: e.Event, key: str | None = None, **values) -> e.Event:
        request = {"group_id": event.group_id, "event_id": event.event_id, "expected_version": event.version} | values
        return (await self.call(account_id, "UpdateEvent", e.UpdateEventRequest(**request), key)).event

    async def cancel(self, account_id: str, event: e.Event, key: str | None = None) -> e.Event:
        return (await self.call(account_id, "CancelEvent", e.CancelEventRequest(
            group_id=event.group_id, event_id=event.event_id), key)).event

    async def answer(self, account_id: str, event: e.Event, answer: str, key: str | None = None) -> e.Rsvp:
        return (await self.call(account_id, "SetRsvp", e.SetRsvpRequest(
            group_id=event.group_id, event_id=event.event_id, answer=f"RSVP_ANSWER_{answer}"), key)).rsvp

    async def go(self, account_id: str, event: e.Event, step: str, key: str | None = None) -> e.CircleDay:
        return (await self.call(account_id, "SetJourney", e.SetJourneyRequest(
            group_id=event.group_id, event_id=event.event_id, step=f"JOURNEY_STEP_{step}"), key)).day

    async def day(self, account_id: str, event: e.Event) -> e.CircleDay:
        return (await self.call(account_id, "GetCircleDay", e.GetCircleDayRequest(
            group_id=event.group_id, event_id=event.event_id))).day

    async def trigger(self, account_id: str, event: e.Event, action: int, key: str | None = None, **values) -> str:
        return (await self.call(account_id, "CallOrNotify", e.CallOrNotifyRequest(
            group_id=event.group_id, event_id=event.event_id, action=action, **values), key)).call_id

    # --- Time and jobs ---

    async def run_jobs(self) -> None:
        """Run everything that is due, as a freshly started service would."""
        runner = JobRunner(jobs, self.sessions, self.handlers)
        while await runner.run_next():
            pass

    async def pass_time(self, event: e.Event, **delta) -> None:
        """Let time pass for one event: move it, its jobs and its messages into the past."""
        passed, table, key = dt.timedelta(**delta), jobs.table, uuid.UUID(event.event_id)
        async with self.sessions.begin() as session:
            await session.execute(update(Event).where(Event.event_id == key).values(
                start_time=Event.start_time - passed, end_time=Event.end_time - passed))
            await session.execute(update(EventCall).where(EventCall.event_id == key).values(
                expire_time=EventCall.expire_time - passed))
            for job in (await session.execute(select(table).where(self._of(event)))).all():
                payload, job_key = dict(job.payload), job.key
                for name in {"start_time", "expire_time"} & payload.keys():
                    old = dt.datetime.fromisoformat(payload[name]).astimezone(dt.timezone.utc)
                    payload[name] = (old - passed).isoformat()
                    job_key = job_key.replace(old.isoformat(), payload[name])
                await session.execute(update(table).where(table.c.job_id == job.job_id).values(
                    key=job_key, payload=payload, due_time=job.due_time - passed,
                    next_attempt_time=job.next_attempt_time - passed))

    async def retry_now(self, event: e.Event) -> None:
        """Do not wait for the delay after a failure."""
        table = jobs.table
        async with self.sessions.begin() as session:
            await session.execute(update(table).where(
                self._of(event), table.c.attempts > 0, table.c.finish_time.is_(None)).values(next_attempt_time=func.now()))

    @staticmethod
    def _of(event: e.Event):
        payload = jobs.table.c.payload
        calls = select(func.cast(EventCall.trigger_id, jobs.table.c.key.type)).where(
            EventCall.event_id == uuid.UUID(event.event_id))
        return ((payload["event_id"].astext == event.event_id) | (payload["data"]["event_id"].astext == event.event_id)
                | jobs.table.c.key.in_(calls))

    async def waiting(self, event: e.Event, name: str) -> list:
        table = jobs.table
        async with self.sessions() as session:
            return list((await session.execute(select(table).where(
                self._of(event), table.c.name == name, table.c.finish_time.is_(None)).order_by(table.c.due_time))).all())

    async def reminders(self, event: e.Event) -> list[dt.datetime]:
        """When the reminders that are still to come are due."""
        return [job.due_time for job in await self.waiting(event, "remind")]

    def told(self, event: e.Event, kind: int) -> list[list[str]]:
        """Whom each accepted notification of a kind went to."""
        return [list(r.account_ids) for r in self.notification.about(event.event_id, kind)]


@pytest.fixture
async def world(db_engine, pki):
    group, notification, call, sessions = FakeGroupService(), FakeNotification(), FakeCall(), session_factory(db_engine)

    def connect(service, port, workload="event-svc"):
        return secure_channel(service, client_tls(workload, pki), host="127.0.0.1", port=port, retries=False)

    async with (
        serve("group-svc", [lambda s: group_pb2_grpc.add_GroupServiceServicer_to_server(group, s)], pki) as one,
        serve("notification-svc", [lambda s: notification_pb2_grpc.add_NotificationServiceServicer_to_server(notification, s)],
              pki) as two,
        serve("call-svc", [lambda s: call_pb2_grpc.add_CallServiceServicer_to_server(call, s)], pki) as three,
        connect("group-svc", one) as to_group, connect("notification-svc", two) as to_notification,
        connect("call-svc", three) as to_call,
    ):
        client, outbound = GroupClient(to_group), Outbound(to_notification, to_call)
        deps = Dependencies(sessions, client, outbound)
        async with (serve("event-svc", [lambda s: event_pb2_grpc.add_EventServiceServicer_to_server(EventService(deps), s)],
                          pki) as port, connect("event-svc", port, "api-gateway") as channel):
            yield World(sessions, group, notification, call, event_pb2_grpc.EventServiceStub(channel), pki,
                        {**outbound.handlers(), **Schedule(client, outbound).handlers()})


@pytest.fixture
def fails():
    """Expect an RPC error with a gRPC status and a CircleUp reason."""

    @contextmanager
    def expect(code: str, reason: str | None = None):
        with pytest.raises(grpc.aio.AioRpcError) as info:
            yield
        assert (info.value.code().name, error_reason(info.value)) == (code, reason or code)

    return expect


__all__ = ["CHANGED", "REMINDER", "STARTED", "ahead", "stamp"]
