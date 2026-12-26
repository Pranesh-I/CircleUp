"""OPEN-09, OPEN-18: deleting one's own account, and following it until every service has erased its part."""
from __future__ import annotations

import asyncio
import datetime as dt
import logging
import uuid

import pytest
from conftest import access_token
from sqlalchemy import delete, func, select, update

from circleup.common.v1 import events_pb2
from circleup_events import Consumer, JobRunner
from circleup_events.contract import EVENT_TYPES
from identity_svc import operator
from identity_svc.config import IdentitySettings
from identity_svc.deletion import SERVICES, Deletions
from identity_svc.models import Account, Contact, Deletion, ErasureReport, Invitation, Membership, jobs, messaging

ERASED, PSEUDONYMIZED = events_pb2.ERASURE_OUTCOME_ERASED, events_pb2.ERASURE_OUTCOME_PSEUDONYMIZED
OTHERS = sorted(SERVICES - {"group-svc"})


class SignIns:
    """The identity provider, for the day when this service may delete users there."""

    def __init__(self, allowed=True):
        self.allowed, self.deleted, self.down = allowed, [], False

    async def delete(self, subject):
        if self.down:
            raise OSError("no route")
        if self.allowed:
            self.deleted.append(subject)
        return self.allowed


@pytest.fixture
async def clean(world):
    async with world.sessions.begin() as session:
        await session.execute(delete(jobs.table))
    return world


async def remove(world, account_id) -> events_pb2.DomainEvent:
    """Delete the account and return the event that says so."""
    await world.call("DeleteMyAccount", account_id)
    async with world.sessions() as session:
        bodies = await session.scalars(select(messaging.outbox.c.body).where(
            messaging.outbox.c.routing_key == "identity.account_deleted"))
        events = [events_pb2.DomainEvent.FromString(b) for b in bodies]
    return next(e for e in events if e.account_deleted.account_id == account_id)


async def report(world, event, service, *, outcome=None, deletions=None, **changes) -> bool:
    """What a service sends when it is done, delivered as the broker would."""
    outcome = outcome if outcome is not None else PSEUDONYMIZED if service == "expense-svc" else ERASED
    message = events_pb2.AccountDataErased(**({"account_id": event.account_deleted.account_id,
                                               "deletion_event_id": event.event_id, "outcome": outcome} | changes))
    message.erase_time.FromDatetime(dt.datetime.now(dt.timezone.utc))
    body = events_pb2.DomainEvent(event_id=str(uuid.uuid4()), producer=service, account_data_erased=message)
    consumer = Consumer(messaging, world.sessions, (deletions or Deletions()).event_handlers(), retry_seconds=0.01)
    return await asyncio.create_task(consumer.process(EVENT_TYPES["account_data_erased"], body.SerializeToString(), service))


async def work(world, deletions, *, day=False) -> None:
    """Run the jobs of deletions that are due. ``day``: as if a day had passed."""
    table = jobs.table
    if day:
        async with world.sessions.begin() as session:
            await session.execute(update(table).where(table.c.finish_time.is_(None)).values(next_attempt_time=func.now()))
    runner = JobRunner(jobs, world.sessions, deletions.job_handlers())

    async def run():
        # One round only: each follow-up schedules the next one for tomorrow.
        while await runner.run_next():
            pass

    await asyncio.create_task(run())


async def sent(world, event) -> bool:
    """Whether the event waits to be sent (again)."""
    table = messaging.outbox
    async with world.sessions() as session:
        return await session.scalar(select(table.c.publish_time.is_(None)).where(table.c.event_id == uuid.UUID(event.event_id)))


async def mark_sent(world) -> None:
    async with world.sessions.begin() as session:
        await session.execute(update(messaging.outbox).values(publish_time=func.now()))


async def row(world, account_id) -> Account:
    async with world.sessions() as session:
        return await session.get_one(Account, uuid.UUID(account_id))


async def completed(world, event) -> bool:
    async with world.sessions() as session:
        return (await session.get_one(Deletion, uuid.UUID(event.event_id))).complete_time is not None


async def test_access_ends_at_once_and_personal_data_goes(clean):
    world = clean
    ann = await world.account("Ann", email="ann@example.com", subject="s-ann", platform_admin=True)
    ben = await world.account("Ben", email="ben@example.com")
    organization = await world.organization(admins=[ann], members=[ben])
    async with world.sessions.begin() as session:
        for number, (address, accepted) in enumerate((("ann@example.com", uuid.UUID(ann)), ("ben@example.com", uuid.UUID(ben)))):
            session.add(Invitation(organization_id=uuid.UUID(organization), kind="EMAIL", address=address, status="ACCEPTED",
                                   token_hash=bytes([number]) * 32, accepted_by=accepted, inviter_account_id=uuid.UUID(ann),
                                   expire_time=world.now))
    reply = await world.call("DeleteMyAccount", ann)
    assert reply.deletion_due_time.ToDatetime(tzinfo=dt.timezone.utc) == world.now + dt.timedelta(days=30)

    for method in ("GetMyAccount", "DeleteMyAccount", "ListOrganizations"):
        assert await world.refused(method, ann) == "ACCOUNT_NOT_ACTIVE"
    principal = await world.call("ResolvePrincipal", access_token=access_token("s-ann"))
    assert principal.principal.account_id == ann and not principal.signed_principal, "signed in again: still locked out"
    account = await row(world, ann)
    assert (account.status, account.display_name, account.avatar_url, account.date_of_birth, account.platform_admin) == (
        "DELETED", "", "", None, False)
    async with world.sessions() as session:
        for model, column in ((Contact, Contact.account_id), (Membership, Membership.account_id)):
            assert await session.scalar(select(func.count()).select_from(model).where(column == uuid.UUID(ann))) == 0
        assert list(await session.scalars(select(Invitation.address))) == ["ben@example.com"]
    names = (await world.call("GetProfilesForService", account_ids=[ann, ben], workload="expense-svc")).profiles
    assert [p.display_name for p in names] == ["Ben"]
    checked = await world.call("CheckEligibility", account_id=ann, workload="group-svc")
    assert not checked.age_eligible and not checked.contact_verified and not checked.organizations


async def test_everything_is_announced_in_the_same_transaction(clean, monkeypatch):
    world, ann = clean, await clean.account("Ann")

    async def broken(*_):
        raise RuntimeError("full")

    with monkeypatch.context() as patch:
        patch.setattr("identity_svc.deletion.revoke_everywhere", broken)
        assert await world.refused("DeleteMyAccount", ann) == "INTERNAL"
    assert (await row(world, ann)).display_name == "Ann"
    async with world.sessions() as session:
        assert await session.scalar(select(func.count()).select_from(messaging.outbox)) == 0
    event = await remove(world, ann)
    message = event.account_deleted
    assert message.erase_due_time.ToDatetime() - message.delete_time.ToDatetime() == dt.timedelta(days=30)
    assert "Ann" not in str(event)
    async with world.sessions() as session:
        stored = {j.name: j.payload for j in await session.execute(select(jobs.table))}
    assert stored["revoke_sharing"] == stored["revoke_participants"] == {"account_id": ann, "reason": "ACCOUNT_DELETED"}


async def test_who_can_delete(clean):
    world = clean
    assert await world.refused("DeleteMyAccount") in ("UNAUTHENTICATED", "PERMISSION_DENIED")
    suspended = await world.account(status="SUSPENDED")
    assert await world.refused("DeleteMyAccount", suspended) == "ACCOUNT_NOT_ACTIVE"
    last = await world.account()
    organization = await world.organization(admins=[last])
    await world.call("DeleteMyAccount", last)
    assert await world.roles(organization) == {}, "also the last administrator"


async def test_it_is_complete_only_after_every_service_and_the_sign_in(clean):
    world, sign_ins = clean, SignIns()
    deletions, event = Deletions(sign_ins), await remove(world, await world.account(subject="s-ann"))
    ann = event.account_deleted.account_id
    await mark_sent(world)
    assert await report(world, event, "media-svc", deletions=deletions)
    assert not await sent(world, event)
    assert await report(world, event, "group-svc", deletions=deletions)
    assert await sent(world, event), "nobody can add the person to anything now, so the others look once more"
    await mark_sent(world)
    assert await report(world, event, "group-svc", deletions=deletions)
    assert not await sent(world, event), "only once"
    for service in OTHERS:
        await work(world, deletions)
        assert not await completed(world, event) and sign_ins.deleted == []
        assert await report(world, event, service, deletions=deletions)
    await work(world, deletions)
    assert await completed(world, event) and sign_ins.deleted == ["s-ann"]
    assert (await row(world, ann)).subject is None
    await work(world, deletions, day=True)
    assert not await sent(world, event) and sign_ins.deleted == ["s-ann"]


async def test_a_missing_report_is_asked_for_every_day_and_reported_before_the_deadline(clean, caplog):
    world, deletions = clean, Deletions(SignIns())
    event = await remove(world, await world.account())
    await report(world, event, "group-svc")
    for service in OTHERS[1:]:
        await report(world, event, service)
    await mark_sent(world)
    with caplog.at_level(logging.WARNING, "identity_svc.deletion"):
        await work(world, deletions)
        assert not caplog.records and not await sent(world, event), "not before tomorrow"
        await work(world, deletions, day=True)
        assert await sent(world, event)
        await mark_sent(world)
        async with world.sessions.begin() as session:
            await session.execute(update(Deletion).values(
                delete_time=func.now() - dt.timedelta(days=24), erase_due_time=func.now() + dt.timedelta(days=6)))
        await work(world, deletions, day=True)
        assert await sent(world, event)
    assert [r.levelname for r in caplog.records] == ["WARNING", "ERROR"]
    assert all(OTHERS[0] in r.getMessage() and OTHERS[1] not in r.getMessage() for r in caplog.records)


async def test_a_report_from_before_groups_does_not_count(clean):
    world, event = clean, await remove(clean, await clean.account())
    for service in [*OTHERS, "group-svc"]:
        await report(world, event, service)
    async with world.sessions() as session:
        assert await Deletions().missing(session, await session.get_one(Deletion, uuid.UUID(event.event_id))) == OTHERS


@pytest.mark.parametrize(("service", "changes"), [
    ("media-svc", {"deletion_event_id": str(uuid.uuid4())}), ("media-svc", {"deletion_event_id": "x"}),
    ("media-svc", {"account_id": str(uuid.uuid4())}), ("media-svc", {"outcome": 0}),
    ("media-svc", {"outcome": PSEUDONYMIZED})])
async def test_a_wrong_report_counts_for_nothing(clean, service, changes):
    event = await remove(clean, await clean.account())
    await report(clean, event, service, **changes)
    async with clean.sessions() as session:
        assert await session.scalar(select(func.count()).select_from(ErasureReport)) == 0


async def test_without_rights_at_the_provider_an_operator_finishes_it(clean):
    """The state today: this service may not delete users at Cognito."""
    world, deletions = clean, Deletions()

    async def run(*args) -> str:
        return await operator.execute(operator.parser().parse_args(args), world.sessions, IdentitySettings())

    assert await run("deletions") == "no unfinished deletions"
    ann = await world.account(subject="s-ann")
    with pytest.raises(SystemExit, match="was not deleted"):
        await run("confirm-sign-in-deleted", "--account", ann)
    event = await remove(world, ann)
    for service in ["group-svc", *OTHERS]:
        await report(world, event, service)
    await work(world, deletions)
    await work(world, deletions, day=True)
    assert not await completed(world, event) and (await row(world, ann)).subject == "s-ann"
    listed = await run("deletions")
    assert ann in listed and "s-ann" in listed and "no service" in listed
    assert (await run("confirm-sign-in-deleted", "--account", ann)).endswith("is complete")
    assert await completed(world, event) and (await row(world, ann)).subject is None


async def test_a_provider_that_is_down_is_asked_again(clean):
    world, sign_ins = clean, SignIns()
    sign_ins.down, deletions = True, Deletions(sign_ins)
    event = await remove(world, await world.account())
    for service in ["group-svc", *OTHERS]:
        await report(world, event, service)
    await work(world, deletions)
    assert not await completed(world, event)
    sign_ins.down = False
    await work(world, deletions, day=True)
    assert await completed(world, event)
