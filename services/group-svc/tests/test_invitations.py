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
