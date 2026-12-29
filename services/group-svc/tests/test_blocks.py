"""CU-228: blocking somebody."""
from __future__ import annotations

import uuid

from sqlalchemy import func, or_, select
from test_addressed_invitations import new_address
from test_addressed_invitations import send as invite
from test_chat import read, send
from test_ownership import delete_account

from circleup.group.v1 import group_pb2 as g
from group_svc.models import Block


async def block(world, person, other=None, **target) -> None:
    await world.call(person, "BlockAccount", g.BlockAccountRequest(**(target or {"blocked_account_id": other})))


async def blocked(world, person) -> dict[str, str]:
    reply = await world.call(person, "ListBlockedAccounts", g.ListBlockedAccountsRequest())
    return {a.account_id: a.display_name for a in reply.accounts}


async def test_the_words_of_a_blocked_person_are_hidden_only_from_who_blocked(world):
    group_id, (owner, member, other) = await world.group_of(3)
    await send(world, owner, group_id, "rude")
    await send(world, other, group_id, "kind")
    await block(world, member, owner)
    await block(world, member, owner)  # repeated
    seen = (await read(world, member, group_id)).messages
    assert [(m.text, m.hidden, m.deleted) for m in seen] == [("", True, True), ("kind", False, False)]
    for person in (owner, other):
        assert [(m.text, m.hidden) for m in (await read(world, person, group_id)).messages] == [("rude", False), ("kind", False)]
    changed = (await read(world, member, group_id, after_change=0)).messages
    assert [m.text for m in changed] == ["", "kind"], "also while the conversation is open"
    await world.call(member, "UnblockAccount", g.UnblockAccountRequest(account_id=owner))
    assert [m.text for m in (await read(world, member, group_id)).messages] == ["rude", "kind"]
    assert await blocked(world, member) == {}


async def test_the_list_has_names_also_without_identity(world):
    _, (owner, member) = await world.group_of(2)
    world.identity.people[owner].name = "Olga"
    await block(world, member, owner)
    assert await blocked(world, member) == {owner: "Olga"}
    assert await blocked(world, owner) == {}, "the other person learns nothing"
    world.identity.down = True
    assert await blocked(world, member) == {owner: ""}


async def test_only_people_one_has_met_can_be_blocked(world, fails):
    group_id, (owner, member) = await world.group_of(2)
    for stranger in (world.person(), str(uuid.uuid4()), "", "a\x00"):
        with fails("NOT_FOUND"):
            await block(world, member, stranger)
    with fails("INVALID_ARGUMENT"):
        await block(world, member, member)
    with fails("INVALID_ARGUMENT"):
        await world.call(member, "BlockAccount", g.BlockAccountRequest())
    await world.remove(owner, group_id, member)
    await block(world, member, owner)  # also after leaving


async def test_an_unwanted_inviter_is_blocked_from_the_invitation(world, fails):
    group_id, (owner, _) = await world.group_of(2)
    second, (friend, _) = await world.group_of(2)
    address = new_address()
    guest = world.person(contacts=(address,))
    unwanted = (await invite(world, owner, group_id, address)).invitation
    await invite(world, friend, second, address)
    with fails("NOT_FOUND", "INVITATION_INVALID"):
        await block(world, world.person(), invitation_id=unwanted.invitation_id)  # somebody else's
    await block(world, guest, invitation_id=unwanted.invitation_id)
    await invite(world, owner, group_id, address)
    mine = (await world.call(guest, "ListMyInvitations", g.ListMyInvitationsRequest())).invitations
    assert [i.group_id for i in mine] == [second]


async def test_a_deleted_account_is_in_no_block(world):
    _, (owner, member, other) = await world.group_of(3)
    await block(world, member, owner)
    await block(world, owner, other)
    await delete_account(world, owner)
    async with world.sessions() as session:
        assert await session.scalar(select(func.count()).select_from(Block).where(
            or_(Block.account_id == owner, Block.blocked_account_id == owner))) == 0
