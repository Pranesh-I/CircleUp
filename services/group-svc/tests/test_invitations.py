"""CU-035 to CU-038: tokens, links, preview, accept and decline."""
from __future__ import annotations

import asyncio
import datetime as dt
import hashlib
import logging
import uuid

import grpc
import pytest
from sqlalchemy import func, select, update

from circleup.group.v1 import group_pb2 as g
from circleup.identity.v1 import identity_pb2 as i
from circleup_grpc import ConfigurationError, error_reason
from group_svc.invitations import DEFAULT_LIFETIME, lifetime_from_env
from group_svc.models import Group, Invitation, Membership

LINK = g.INVITATION_CHANNEL_LINK


def by_token(token):
    return Invitation.token_hash == hashlib.sha256(token.encode()).digest()


async def row(world, token) -> Invitation:
    async with world.sessions() as session:
        return (await session.scalars(select(Invitation).where(by_token(token)))).one()


async def set_group(world, group_id, **values):
    async with world.sessions.begin() as session:
        await session.execute(update(Group).where(Group.group_id == uuid.UUID(group_id)).values(**values))


async def invited(world, size=1):
    group_id, people = await world.group_of(size)
    return group_id, people[0], await world.invite(people[0], group_id)


def decline(world, account_id, token):
    return world.call(account_id, "DeclineInvitation", g.DeclineInvitationRequest(token=token))


def preview(world, account_id, token):
    return world.call(account_id, "ResolveInvitation", g.ResolveInvitationRequest(token=token))


async def outcomes(*calls) -> list[str]:
    """Run at the same time. "" for a success, else the reason."""
    results = await asyncio.gather(*calls, return_exceptions=True)
    assert all(not isinstance(r, BaseException) or isinstance(r, grpc.aio.AioRpcError) for r in results), results
    return sorted((error_reason(r) or "?") if isinstance(r, grpc.aio.AioRpcError) else "" for r in results)


# --- CU-035: token, hash, expiry and binding ---

async def test_token_is_random_and_only_its_hash_is_stored(world, caplog):
    caplog.set_level(logging.DEBUG)
    group_id, owner, token = await invited(world)
    stored = await row(world, token)
    assert len(token) >= 43 and token != await world.invite(owner, group_id)
    assert (str(stored.group_id), stored.inviter_account_id) == (group_id, owner)
    assert (stored.channel, stored.status) == ("LINK", "PENDING")
    assert stored.expire_time - stored.create_time == dt.timedelta(days=7)
    values = [getattr(stored, c.key) for c in Invitation.__table__.columns]
    assert token not in str(values) and token.encode() not in values
    await world.accept(world.person(), token)
    assert token not in caplog.text


def test_lifetime_is_configurable_within_limits():
    name = "CIRCLEUP_GROUP_INVITATION_HOURS"
    assert lifetime_from_env({}) == DEFAULT_LIFETIME == dt.timedelta(days=7)
    assert lifetime_from_env({name: "24"}) == dt.timedelta(days=1)
    for value in ("0", "721", "-1", "x", "1.5", "²"):
        with pytest.raises(ConfigurationError):
            lifetime_from_env({name: value})


async def test_expired_token_is_refused_everywhere(world, fails):
    _, _, token = await invited(world)
    past = func.now() - dt.timedelta(hours=1)
    async with world.sessions.begin() as session:
        await session.execute(update(Invitation).where(by_token(token)).values(
            create_time=past - dt.timedelta(hours=1), expire_time=past))
    for method in (world.accept, lambda a, t: decline(world, a, t), lambda a, t: preview(world, a, t)):
        with fails("FAILED_PRECONDITION", "INVITATION_EXPIRED"):
            await method(world.person(), token)
    assert (await row(world, token)).status == "PENDING"


# --- CU-036: create a link ---

async def test_owner_creates_a_link(world):
    group_id, (owner,) = await world.group_of(1, name="Goa")
    reply = await world.call(owner, "CreateInvitation", g.CreateInvitationRequest(group_id=group_id, channel=LINK))
    invitation = reply.invitation
    assert (invitation.group_id, invitation.group_name, invitation.inviter_account_id) == (group_id, "Goa", owner)
    assert (invitation.channel, invitation.status, invitation.address_hint) == (LINK, g.INVITATION_STATUS_PENDING, "")
    assert invitation.expire_time.ToDatetime(dt.timezone.utc) == (await row(world, reply.token)).expire_time


async def test_only_the_owner_of_an_open_group_invites(world, fails):
    group_id, (owner, member) = await world.group_of(2)
    with fails("PERMISSION_DENIED"):
        await world.invite(member, group_id)
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await world.invite(world.person(), group_id)
    await set_group(world, group_id, suspend_time=func.now())
    with fails("FAILED_PRECONDITION", "GROUP_NOT_ACTIVE"):
        await world.invite(owner, group_id)


async def test_link_request_is_validated(world, fails):
    group_id, (owner,) = await world.group_of(1)
    for values in ({}, {"channel": LINK, "address": "a@example.com"}):
        with fails("INVALID_ARGUMENT"):
            await world.call(owner, "CreateInvitation", g.CreateInvitationRequest(group_id=group_id, **values))
    with fails("UNIMPLEMENTED", "NOT_IMPLEMENTED"):
        await world.call(owner, "CreateInvitation", g.CreateInvitationRequest(
            group_id=group_id, channel=g.INVITATION_CHANNEL_EMAIL, address="a@example.com"))


async def test_ownership_lost_during_the_check_stops_the_invitation(world, fails):
    group_id, (owner, member) = await world.group_of(2)

    async def transfer():
        async with world.sessions() as session:
            successor = await session.scalar(select(Membership.membership_id).where(Membership.account_id == member))
        await set_group(world, group_id, owner_membership_id=successor)

    world.identity.meanwhile = transfer
    with fails("PERMISSION_DENIED"):
        await world.invite(owner, group_id)


# --- CU-037: preview, accept and decline ---

async def test_preview_shows_the_inviter_name_and_no_other_member(world):
    group_id, (owner, member) = await world.group_of(2, name="Goa")
    world.identity.people[owner].name = "Asha"
    reply = await preview(world, world.person(), await world.invite(owner, group_id))
    assert (reply.invitation.group_name, reply.invitation.inviter_display_name, reply.member_count) == ("Goa", "Asha", 2)
    assert owner not in str(reply) and member not in str(reply)
    assert "GetProfilesForService" in world.identity.calls


async def test_accept_joins_and_activates(world):
    group_id, _, token = await invited(world)
    guest = world.person()
    group = await world.accept(guest, token)
    assert (group.group_id, group.status, group.member_count) == (group_id, g.GROUP_STATUS_ACTIVE, 2)
    assert group == await world.get(guest, group_id)
    stored = await row(world, token)
    assert (stored.status, stored.responder_account_id) == ("ACCEPTED", guest) and stored.respond_time


@pytest.mark.parametrize(("person", "code", "reason"), [
    ({"age": 17}, "PERMISSION_DENIED", "AGE_NOT_ELIGIBLE"),
    ({"status": i.ACCOUNT_STATUS_DELETED}, "PERMISSION_DENIED", "ACCOUNT_NOT_ACTIVE"),
    ({"verified": False}, "FAILED_PRECONDITION", "CONTACT_NOT_VERIFIED")])
async def test_ineligible_people_cannot_join_and_the_link_survives(world, fails, person, code, reason):
    _, _, token = await invited(world)
    with fails(code, reason):
        await world.accept(world.person(**person), token)
    assert (await world.accept(world.person(age=18), token)).member_count == 2


async def test_age_rule_that_changes_during_the_check_is_applied(world, fails):
    _, _, token = await invited(world)

    async def tighten():
        world.rules.rules.join_maximum_age = 25

    world.identity.meanwhile = tighten
    with fails("PERMISSION_DENIED", "AGE_NOT_ELIGIBLE"):
        await world.accept(world.person(age=30), token)


async def test_full_group_refuses_and_the_link_survives(world, fails):
    world.rules.rules.group_maximum_size = 2
    _, _, token = await invited(world, 2)
    guest = world.person()
    with fails("RESOURCE_EXHAUSTED", "GROUP_FULL"):
        await world.accept(guest, token)
    world.rules.rules.group_maximum_size = 3
    assert (await world.accept(guest, token)).member_count == 3


async def test_last_seat_goes_to_one_of_many(world):
    world.rules.rules.group_maximum_size = 3
    group_id, (owner, _) = await world.group_of(2)
    tokens = [await world.invite(owner, group_id) for _ in range(6)]
    assert await outcomes(*(world.accept(world.person(), t) for t in tokens)) == [""] + ["GROUP_FULL"] * 5
    assert (await world.get(owner, group_id)).member_count == 3


async def test_identity_outage_admits_nobody_but_declining_works(world, fails):
    _, _, token = await invited(world)
    world.identity.down = True
    with fails("UNAVAILABLE"):
        await world.accept(world.person(), token)
    assert (await row(world, token)).status == "PENDING"
    await decline(world, world.person(), token)


@pytest.mark.parametrize("state", ["suspend_time", "close_time"])
async def test_suspended_and_closed_groups_admit_nobody(world, fails, state):
    group_id, _, token = await invited(world)
    await set_group(world, group_id, **{state: func.now()})
    with fails("FAILED_PRECONDITION", "GROUP_NOT_ACTIVE"):
        await world.accept(world.person(), token)
    with fails("FAILED_PRECONDITION", "GROUP_NOT_ACTIVE"):
        await preview(world, world.person(), token)


async def test_decline_uses_the_link_up(world, fails):
    group_id, owner, token = await invited(world)
    guest = world.person()
    for _ in range(2):  # repeating it is harmless
        await decline(world, guest, token)
    assert (await row(world, token)).status == "DECLINED"
    with fails("NOT_FOUND", "INVITATION_INVALID"):
        await world.accept(guest, token)
    group = await world.get(owner, group_id)
    assert (group.member_count, group.version) == (1, 1)


async def test_unknown_token_or_an_id_is_refused(world, fails):
    _, _, token = await invited(world)
    invitation_id = str((await row(world, token)).invitation_id)
    for values in ({"token": "nope"}, {"token": ""}, {"invitation_id": invitation_id}):
        with fails("NOT_FOUND", "INVITATION_INVALID"):
            await world.call(world.person(), "AcceptInvitation", g.AcceptInvitationRequest(**values))
    with fails("INVALID_ARGUMENT"):
        await world.call(world.person(), "AcceptInvitation", g.AcceptInvitationRequest())
    with fails("UNAUTHENTICATED"):
        await world.accept(None, token)


# --- CU-038: once only, no duplicates, revision ---

async def test_one_link_admits_one_person_even_at_the_same_moment(world):
    group_id, owner, token = await invited(world)
    assert await outcomes(*(world.accept(world.person(), token) for _ in range(6))) == [""] + ["INVITATION_INVALID"] * 5
    group = await world.get(owner, group_id)
    assert (group.member_count, group.version) == (2, 2)


async def test_one_person_with_many_links_joins_once(world):
    group_id, (owner, _) = await world.group_of(2)
    guest, tokens = world.person(), [await world.invite(owner, group_id) for _ in range(5)]
    assert await outcomes(*(world.accept(guest, t) for t in tokens)) == [""] + ["ALREADY_EXISTS"] * 4
    assert (await world.get(owner, group_id)).member_count == 3
    assert sorted([(await row(world, t)).status for t in tokens]) == ["ACCEPTED"] + ["PENDING"] * 4, "others are not wasted"


async def test_accept_and_decline_at_the_same_moment_have_one_winner(world):
    group_id, owner, token = await invited(world)
    result = await outcomes(world.accept(world.person(), token), decline(world, world.person(), token))
    assert result == ["", "INVITATION_INVALID"]
    joined = (await row(world, token)).status == "ACCEPTED"
    assert (await world.get(owner, group_id)).member_count == 1 + joined


async def test_repeated_accept_returns_the_group_and_changes_nothing(world, fails):
    group_id, owner, token = await invited(world)
    guest = world.person()
    first = await world.accept(guest, token)
    assert await world.accept(guest, token) == first and first.version == 2
    # After the membership ended, the used link does not let the person back in; a new one does.
    async with world.sessions.begin() as session:
        await session.execute(update(Membership).where(Membership.account_id == guest).values(end_time=func.now()))
    with fails("NOT_FOUND", "INVITATION_INVALID"):
        await world.accept(guest, token)
    group = await world.accept(guest, await world.invite(owner, group_id))
    assert (group.member_count, group.version) == (2, 3)
