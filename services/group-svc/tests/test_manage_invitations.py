"""CU-055: the owner lists, withdraws and resends invitations, and an ended one admits nobody."""
from __future__ import annotations

import datetime as dt
import uuid

import pytest
from sqlalchemy import func, update
from test_addressed_invitations import accept, new_address, row, send
from test_invitations import outcomes

from circleup.group.v1 import group_pb2 as g
from group_svc.invitations import by_token
from group_svc.models import Invitation

LINK, EMAIL = g.INVITATION_CHANNEL_LINK, g.INVITATION_CHANNEL_EMAIL


async def link(world, owner, group_id) -> tuple[str, str]:
    """The ID and token of a new link."""
    reply = await world.call(owner, "CreateInvitation", g.CreateInvitationRequest(group_id=group_id, channel=LINK))
    return reply.invitation.invitation_id, reply.token


async def listed(world, actor, group_id, **values) -> g.ListGroupInvitationsResponse:
    return await world.call(actor, "ListGroupInvitations", g.ListGroupInvitationsRequest(group_id=group_id, **values))


async def ids(world, owner, group_id, status=0) -> list[str]:
    return [i.invitation_id for i in (await listed(world, owner, group_id, status=status)).invitations]


def withdraw(world, actor, group_id, invitation_id):
    return world.call(actor, "RevokeInvitation", g.RevokeInvitationRequest(group_id=group_id, invitation_id=invitation_id))


async def expire(world, invitation_id):
    async with world.sessions.begin() as session:
        await session.execute(update(Invitation).where(Invitation.invitation_id == uuid.UUID(invitation_id)).values(
            create_time=func.now() - dt.timedelta(hours=2), expire_time=func.now() - dt.timedelta(hours=1)))


async def test_the_list_shows_every_status_and_no_secret(world, fails):
    group_id, (owner,) = await world.group_of(1)
    expired, _ = await link(world, owner, group_id)
    await expire(world, expired)
    (used, token), (declined, refused), (gone, _), (open_, secret) = [await link(world, owner, group_id) for _ in range(4)]
    address = new_address()
    mailed = (await send(world, owner, group_id, address)).invitation.invitation_id
    await world.accept(world.person(), token)
    await world.call(world.person(), "DeclineInvitation", g.DeclineInvitationRequest(token=refused))
    await withdraw(world, owner, group_id, gone)

    reply = await listed(world, owner, group_id)
    names = {i.invitation_id: g.InvitationStatus.Name(i.status).removeprefix("INVITATION_STATUS_") for i in reply.invitations}
    assert names == {mailed: "PENDING", open_: "PENDING", gone: "REVOKED", declined: "DECLINED", used: "ACCEPTED",
                     expired: "EXPIRED"}
    first = reply.invitations[0]
    assert (first.invitation_id, first.address_hint, first.inviter_account_id) == (mailed, "a***@example.com", owner)
    assert address not in str(reply) and secret not in str(reply)
    for status in ("PENDING", "REVOKED", "DECLINED", "ACCEPTED", "EXPIRED"):
        wanted = await ids(world, owner, group_id, f"INVITATION_STATUS_{status}")
        assert set(wanted) == {k for k, v in names.items() if v == status}
    with fails("INVALID_ARGUMENT"):
        await listed(world, owner, group_id, status=99)

    pages, page_token = [], ""
    while page := await listed(world, owner, group_id, page_size=4, page_token=page_token):
        pages += [i.invitation_id for i in page.invitations]
        if not (page_token := page.next_page_token):
            break
    assert pages == [i.invitation_id for i in reply.invitations]


async def test_only_the_owner_lists_and_withdraws(world, fails):
    group_id, (owner, member) = await world.group_of(2)
    invitation_id, _ = await link(world, owner, group_id)
    for actor, reason in ((member, "PERMISSION_DENIED"), (world.person(), "NOT_A_MEMBER")):
        for call in (listed(world, actor, group_id), withdraw(world, actor, group_id, invitation_id)):
            with fails("PERMISSION_DENIED", reason):
                await call
    other_group, (other_owner,) = await world.group_of(1)
    for key in (invitation_id, str(uuid.uuid4()), "nonsense", ""):
        with fails("NOT_FOUND", "INVITATION_INVALID"):
            await withdraw(world, other_owner, other_group, key)
    assert (await row(world, invitation_id)).status == "PENDING"


@pytest.mark.parametrize("channel", [LINK, EMAIL])
async def test_a_withdrawn_invitation_admits_nobody(world, fails, channel):
    address = new_address()
    ann = world.person(contacts=(address,))
    group_id, (owner,) = await world.group_of(1)
    if channel == LINK:
        invitation_id, token = await link(world, owner, group_id)
    else:
        invitation_id, token = (await send(world, owner, group_id, address)).invitation.invitation_id, ""
    await withdraw(world, owner, group_id, invitation_id)
    await withdraw(world, owner, group_id, invitation_id)
    stored = await row(world, invitation_id)
    assert (stored.status, stored.address, stored.contact_reference) == ("REVOKED", None, None)
    with fails("NOT_FOUND", "INVITATION_INVALID"):
        await (world.accept(ann, token) if token else accept(world, ann, invitation_id))
    await world.work()
    assert all(request.email != address for request, _ in world.notification.asked), "nor is it sent any more"


async def test_a_used_invitation_cannot_be_withdrawn(world, fails):
    group_id, (owner,) = await world.group_of(1)
    invitation_id, token = await link(world, owner, group_id)
    await world.accept(world.person(), token)
    with fails("NOT_FOUND", "INVITATION_INVALID"):
        await withdraw(world, owner, group_id, invitation_id)
    assert (await row(world, invitation_id)).status == "ACCEPTED"


async def test_resending_is_withdrawing_and_inviting_again(world, fails):
    address = new_address()
    ann = world.person(contacts=(address,))
    group_id, (owner,) = await world.group_of(1)
    old = (await send(world, owner, group_id, address)).invitation.invitation_id
    await world.work()
    await expire(world, old)
    with fails("NOT_FOUND", "INVITATION_INVALID"):
        await accept(world, ann, old)
    await withdraw(world, owner, group_id, old)
    new = (await send(world, owner, group_id, address)).invitation
    stored = await row(world, new.invitation_id)
    assert stored.expire_time - stored.create_time == dt.timedelta(days=7), "a full new period"
    await world.work()
    assert [r.data["invitation_id"] for r in world.notification.accepted if r.email == address] == [old, new.invitation_id]
    with fails("NOT_FOUND", "INVITATION_INVALID"):
        await accept(world, ann, old)
    assert (await accept(world, ann, new.invitation_id)).group.member_count == 2


async def test_withdrawing_and_accepting_at_the_same_moment(world):
    for _ in range(5):
        group_id, (owner,) = await world.group_of(1)
        invitation_id, token = await link(world, owner, group_id)
        results = await outcomes(world.accept(world.person(), token), withdraw(world, owner, group_id, invitation_id))
        assert results == ["", "INVITATION_INVALID"], "exactly one of them succeeds"
        async with world.sessions() as session:
            stored = (await session.scalars(Invitation.__table__.select().with_only_columns(Invitation.status).where(
                by_token(token)))).one()
        assert (stored == "ACCEPTED") == ((await world.get(owner, group_id)).member_count == 2)
