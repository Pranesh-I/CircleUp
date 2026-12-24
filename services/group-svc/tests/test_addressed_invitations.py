"""CU-054: invitations to an email address or phone number, and the stored request to deliver them."""
from __future__ import annotations

import asyncio
import datetime as dt
import logging
import uuid

import grpc
import pytest
from fake_identity import reference
from sqlalchemy import func, insert, select, update

from circleup.group.v1 import group_pb2 as g
from circleup.identity.v1 import identity_pb2 as i
from circleup.notification.v1 import notification_pb2 as n
from circleup_grpc import ConfigurationError, ResourceExhausted, error_reason
from group_svc import invitations
from group_svc.models import Group, Invitation, InvitationAttempt, Membership, jobs, messaging

EMAIL, PHONE = g.INVITATION_CHANNEL_EMAIL, g.INVITATION_CHANNEL_PHONE


def new_address() -> str:
    return f"ann-{uuid.uuid4().hex}@example.com"


async def send(world, owner, group_id, address, channel=EMAIL):
    return await world.call(owner, "CreateInvitation", g.CreateInvitationRequest(
        group_id=group_id, channel=channel, address=address))


async def invited(world, **person):
    """A group with an invitation to a person who has verified that address."""
    address = new_address()
    owner, ann = world.person(name="Olga"), world.person(contacts=(address,), **person)
    group = await world.create(owner)
    invitation = (await send(world, owner, group.group_id, address)).invitation
    return address, owner, ann, group.group_id, invitation.invitation_id


async def mine(world, account_id, **page) -> g.ListMyInvitationsResponse:
    return await world.call(account_id, "ListMyInvitations", g.ListMyInvitationsRequest(**page))


def accept(world, account_id, invitation_id):
    return world.call(account_id, "AcceptInvitation", g.AcceptInvitationRequest(invitation_id=invitation_id))


def decline(world, account_id, invitation_id):
    return world.call(account_id, "DeclineInvitation", g.DeclineInvitationRequest(invitation_id=invitation_id))


async def row(world, invitation_id) -> Invitation:
    async with world.sessions() as session:
        return await session.get(Invitation, uuid.UUID(invitation_id))


async def count(world, model, *where) -> int:
    async with world.sessions() as session:
        return await session.scalar(select(func.count()).select_from(model).where(*where))


async def attempts(world, group_id, number, account_id=None, age=dt.timedelta()):
    async with world.sessions.begin() as session:
        await session.execute(insert(InvitationAttempt), [
            {"attempt_id": uuid.uuid4(), "account_id": account_id or str(uuid.uuid4()), "group_id": uuid.UUID(group_id),
             "create_time": dt.datetime.now(dt.timezone.utc) - age} for _ in range(number)])


async def refusal(call) -> tuple[str, str, str]:
    """Everything a caller can see of a refusal, except the request ID."""
    with pytest.raises(grpc.aio.AioRpcError) as info:
        await call
    return info.value.code().name, error_reason(info.value), info.value.details().split(" (request_id=")[0]


# --- who sees and answers it ---

async def test_the_person_with_the_verified_address_sees_and_accepts_it(world):
    address, _, ann, group_id, invitation_id = await invited(world)
    found = list((await mine(world, ann)).invitations)
    assert [(f.invitation_id, f.group_id, f.group_name, f.inviter_display_name, f.address_hint, f.status) for f in found] == [
        (invitation_id, group_id, "Trip", "Olga", "a***@example.com", g.INVITATION_STATUS_PENDING)]
    assert found[0].inviter_account_id == ""
    joined = (await accept(world, ann, invitation_id)).group
    assert (joined.group_id, joined.member_count, joined.status) == (group_id, 2, g.GROUP_STATUS_ACTIVE)
    assert list((await mine(world, ann)).invitations) == []
    assert (await accept(world, ann, invitation_id)).group == joined, "a repeated request changes nothing"


async def test_phone_and_other_spellings_of_an_address(world, fails):
    phone, address = f"+91{uuid.uuid4().int % 10**10:010}", new_address()
    owner, ann = world.person(), world.person(contacts=(phone, address))
    group_id = (await world.create(owner)).group_id
    by_phone = (await send(world, owner, group_id, f" {phone} ", PHONE)).invitation
    assert (by_phone.address_hint, by_phone.channel) == (f"+91***{phone[-2:]}", PHONE)
    by_email = (await send(world, owner, group_id, f" {address.upper()} ")).invitation
    assert [f.invitation_id for f in (await mine(world, ann)).invitations] == [by_email.invitation_id, by_phone.invitation_id]
    for channel, wrong in ((EMAIL, ""), (EMAIL, "  "), (EMAIL, phone), (PHONE, address), (EMAIL, "a" * 321), (EMAIL, "a\0@b.co")):
        with fails("INVALID_ARGUMENT"):
            await send(world, owner, group_id, wrong, channel)


async def test_declining_ends_it(world, fails):
    _, _, ann, _, invitation_id = await invited(world)
    await decline(world, ann, invitation_id)
    await decline(world, ann, invitation_id)
    assert (await row(world, invitation_id)).status == "DECLINED"
    with fails("NOT_FOUND", "INVITATION_INVALID"):
        await accept(world, ann, invitation_id)


async def test_everybody_else_gets_the_answer_for_an_unknown_invitation(world):
    address, owner, ann, group_id, invitation_id = await invited(world)
    stranger = world.person(contacts=(new_address(),))
    withdrawn, expired = [(await send(world, owner, group_id, new_address())).invitation.invitation_id for _ in range(2)]
    link = await world.invite(owner, group_id)
    async with world.sessions.begin() as session:
        await session.execute(update(Invitation).where(Invitation.invitation_id == uuid.UUID(withdrawn)).values(
            **invitations.WITHDRAWN))
        await session.execute(update(Invitation).where(Invitation.invitation_id == uuid.UUID(expired)).values(
            create_time=func.now() - dt.timedelta(hours=2), expire_time=func.now() - dt.timedelta(hours=1)))
        link_id = await session.scalar(select(Invitation.invitation_id).where(invitations.by_token(link)))
    asked = [(stranger, invitation_id), (owner, invitation_id), (world.person(), invitation_id), (ann, withdrawn),
             (ann, expired), (ann, str(link_id)), (ann, str(uuid.uuid4())), (ann, ""), (ann, "nonsense")]
    answers = {await refusal(method(world, *one)) for one in asked for method in (accept, decline)}
    assert answers == {("NOT_FOUND", "INVITATION_INVALID", "The invitation is not valid")}
    assert list((await mine(world, stranger)).invitations) == []
    assert (await row(world, invitation_id)).status == "PENDING"
    assert await count(world, Membership, Membership.group_id == uuid.UUID(group_id)) == 1


async def test_a_suspended_group_is_not_offered_and_pages_do_not_overlap(world):
    address = new_address()
    owner, ann = world.person(), world.person(contacts=(address,))
    groups = [(await world.create(owner)).group_id for _ in range(4)]
    for group_id in groups:
        await send(world, owner, group_id, address)
    async with world.sessions.begin() as session:
        await session.execute(update(Group).where(Group.group_id == uuid.UUID(groups[1])).values(suspend_time=func.now()))
    first = await mine(world, ann, page_size=2)
    second = await mine(world, ann, page_size=2, page_token=first.next_page_token)
    assert [f.group_id for f in (*first.invitations, *second.invitations)] == [groups[3], groups[2], groups[0]]
    assert first.next_page_token and not second.next_page_token


async def test_age_rules_and_a_suspended_account_still_count(world, fails):
    _, _, ann, _, invitation_id = await invited(world, age=30)
    world.rules.rules.join_minimum_age = 40
    with fails("PERMISSION_DENIED", "AGE_NOT_ELIGIBLE"):
        await accept(world, ann, invitation_id)
    world.identity.people[ann].status = i.ACCOUNT_STATUS_SUSPENDED
    for call in (mine(world, ann), accept(world, ann, invitation_id), decline(world, ann, invitation_id)):
        with fails("PERMISSION_DENIED", "ACCOUNT_NOT_ACTIVE"):
            await call
    assert (await row(world, invitation_id)).status == "PENDING"


async def test_without_identity_nothing_is_decided(world, fails):
    address, owner, ann, group_id, invitation_id = await invited(world)
    before = await count(world, InvitationAttempt, InvitationAttempt.account_id == owner)
    world.identity.down = True
    for call in (mine(world, ann), accept(world, ann, invitation_id), decline(world, ann, invitation_id),
                 send(world, owner, group_id, new_address())):
        with fails("UNAVAILABLE"):
            await call
    assert (await row(world, invitation_id)).status == "PENDING"
    assert await count(world, Invitation, Invitation.group_id == uuid.UUID(group_id)) == 1
    assert await count(world, InvitationAttempt, InvitationAttempt.account_id == owner) == before


# --- what the inviter learns, and how often they may ask ---

async def test_the_inviter_cannot_tell_whether_the_address_has_an_account(world):
    used, unused = new_address(), new_address()
    owner = world.person()
    world.person(contacts=(used,))
    group_id = (await world.create(owner)).group_id
    answers = [await send(world, owner, group_id, address) for address in (used, unused)]
    for answer in answers:
        assert answer.token == "" and answer.invitation.address_hint == "a***@example.com"
        answer.invitation.ClearField("invitation_id")
        answer.invitation.ClearField("expire_time")
    assert answers[0] == answers[1]
    assert "GetDeliveryContacts" not in world.identity.calls


async def test_only_the_owner_invites_and_a_refused_person_uses_no_attempt(world, fails):
    group_id, (_, member) = await world.group_of(2)
    asked = len(world.identity.calls)
    with fails("PERMISSION_DENIED"):
        await send(world, member, group_id, new_address())
    assert "GetContactReference" not in world.identity.calls[asked:]
    assert await count(world, InvitationAttempt, InvitationAttempt.account_id == member) == 0


@pytest.mark.parametrize("whose", ["person", "group"])
async def test_limit_holds_for_simultaneous_requests_and_before_identity_is_asked(world, whose):
    owner = world.person()
    groups = [(await world.create(owner)).group_id for _ in range(2)]
    if whose == "person":  # their other group counts too
        await attempts(world, groups[1], invitations.Limits().per_person - 3, owner)
    else:  # what earlier owners sent counts too
        await attempts(world, groups[0], invitations.Limits().per_group - 3)
    world.identity.calls.clear()
    results = await asyncio.gather(*(send(world, owner, groups[0], new_address()) for _ in range(10)), return_exceptions=True)
    refused = [r for r in results if isinstance(r, grpc.aio.AioRpcError)]
    assert [(r.code().name, error_reason(r)) for r in refused] == [("RESOURCE_EXHAUSTED", "RESOURCE_EXHAUSTED")] * 7
    assert world.identity.calls.count("GetContactReference") == 3
    assert await count(world, Invitation, Invitation.group_id == uuid.UUID(groups[0])) == 3


def test_limits_are_configurable_and_have_the_approved_defaults():
    person, group = "CIRCLEUP_GROUP_INVITATIONS_PER_PERSON", "CIRCLEUP_GROUP_INVITATIONS_PER_GROUP"
    assert invitations.limits_from_env({}) == invitations.Limits(per_person=40, per_group=30)
    assert invitations.limits_from_env({person: "5", group: "1000"}) == invitations.Limits(per_person=5, per_group=1000)
    for name in (person, group):
        for value in ("0", "1001", "-1", "x", "1.5"):
            with pytest.raises(ConfigurationError, match=name):
                invitations.limits_from_env({name: value})


@pytest.mark.parametrize("limits", [invitations.Limits(2, 9), invitations.Limits(9, 2)])
async def test_configured_limits_apply(world, limits):
    owner = world.person()
    key = uuid.UUID((await world.create(owner)).group_id)

    async def reserve():
        async with world.sessions.begin() as session:
            await invitations.reserve(session, owner, key, limits)

    await reserve()
    await reserve()
    with pytest.raises(ResourceExhausted):
        await reserve()


async def test_an_invalid_address_counts_and_old_attempts_do_not(world, fails):
    owner = world.person()
    group_id = (await world.create(owner)).group_id
    await attempts(world, group_id, invitations.Limits().per_person, owner, invitations.ATTEMPT_WINDOW)
    with fails("INVALID_ARGUMENT"):
        await send(world, owner, group_id, "nonsense")
    assert await count(world, InvitationAttempt, InvitationAttempt.account_id == owner) == 1, "old ones are deleted"


# --- the stored request, and what is kept ---

async def test_notification_is_requested_until_accepted_and_then_only_the_hint_stays(world):
    world.notification.down = True
    address, _, _, group_id, invitation_id = await invited(world)
    job = await world.job("send_invitation", invitation_id)
    assert job.payload == {"invitation_id": invitation_id} and job.due_time <= dt.datetime.now(dt.timezone.utc)
    for _ in range(2):
        await world.work()
    assert (await row(world, invitation_id)).address == address
    world.notification.down = False
    await world.work()
    await world.work()
    asked = [(request, key) for request, key in world.notification.asked if request.email == address]
    assert [key for _, key in asked] == [str(job.job_id)] * 3 == [r.deduplication_id for r, _ in asked]
    sent, = [r for r in world.notification.accepted if r.email == address]
    stored = await row(world, invitation_id)
    assert (sent.kind, dict(sent.data)) == (n.NOTIFICATION_KIND_GROUP_INVITATION,
                                            {"invitation_id": invitation_id, "group_name": "Trip"})
    assert sent.expire_time.ToDatetime(dt.timezone.utc) == stored.expire_time
    assert (stored.address, stored.address_hint, stored.contact_reference) == (None, "a***@example.com", reference(address))
    assert (await world.job("send_invitation", invitation_id)).finish_time is not None


@pytest.mark.parametrize("end", ["accept", "decline", "expire"])
async def test_what_ended_before_it_was_sent_is_never_sent(world, end):
    address, _, ann, _, invitation_id = await invited(world)
    if end == "expire":
        async with world.sessions.begin() as session:
            await session.execute(update(Invitation).where(Invitation.invitation_id == uuid.UUID(invitation_id)).values(
                create_time=func.now() - dt.timedelta(hours=2), expire_time=func.now() - dt.timedelta(hours=1)))
    else:
        await {"accept": accept, "decline": decline}[end](world, ann, invitation_id)
        stored = await row(world, invitation_id)
        assert (stored.address, stored.contact_reference) == (None, None), "deleted at once"
    await world.work()
    assert all(request.email != address for request, _ in world.notification.asked)
    assert (await row(world, invitation_id)).address is None


async def test_invitation_and_request_commit_together(world, monkeypatch):
    owner = world.person()
    group_id = (await world.create(owner)).group_id

    async def broken(*_):
        raise RuntimeError("no job")

    monkeypatch.setattr("group_svc.outbound.send_invitation", broken)
    assert (await refusal(send(world, owner, group_id, new_address())))[0] == "INTERNAL"
    assert await count(world, Invitation, Invitation.group_id == uuid.UUID(group_id)) == 0


async def test_a_new_invitation_replaces_the_open_one(world, fails):
    address, owner, ann, group_id, old = await invited(world)
    new = (await send(world, owner, group_id, address)).invitation.invitation_id
    assert ((await row(world, old)).status, (await row(world, new)).status) == ("REVOKED", "PENDING")
    assert [f.invitation_id for f in (await mine(world, ann)).invitations] == [new]
    with fails("NOT_FOUND", "INVITATION_INVALID"):
        await accept(world, ann, old)
    await asyncio.gather(*(send(world, owner, group_id, address) for _ in range(3)))
    assert len((await mine(world, ann)).invitations) == 1


async def test_address_and_reference_appear_in_no_log_event_job_or_error(world, caplog, monkeypatch):
    caplog.set_level(logging.DEBUG)
    address, owner, ann, group_id, invitation_id = await invited(world)
    await world.work()
    await accept(world, ann, invitation_id)
    broken = new_address()
    # The database refuses the row, and its message quotes the whole row.
    monkeypatch.setattr(invitations, "masked", lambda *_: None)
    error = await refusal(send(world, owner, group_id, broken))
    assert error[0] == "UNAVAILABLE" and broken not in str(error)
    async with world.sessions() as session:
        stored = str([(await session.execute(select(table))).all() for table in (jobs.table, messaging.outbox)])
    for text in (caplog.text, stored, str([r.__dict__ for r in caplog.records])):
        for secret in (address, broken, reference(address).hex(), str(reference(address))):
            assert secret not in text
