"""CU-195 to CU-197: the group's conversation, its pictures, and who is online."""
from __future__ import annotations

import asyncio
import datetime as dt
import uuid

import pytest
from sqlalchemy import func, select, update
from test_ownership import delete_account

from circleup.group.v1 import group_pb2 as g
from circleup_grpc.context import idempotency_key_var
from group_svc import chat_api
from group_svc.models import ChatMessage, Presence


async def send(world, actor, group_id, text="Hello", key=None, **values) -> g.ChatMessage:
    token = idempotency_key_var.set(key or str(uuid.uuid4()))
    try:
        request = g.SendChatMessageRequest(group_id=group_id, text=text, **values)
        return (await world.call(actor, "SendChatMessage", request)).message
    finally:
        idempotency_key_var.reset(token)


async def read(world, actor, group_id, **values) -> g.ListChatMessagesResponse:
    return await world.call(actor, "ListChatMessages", g.ListChatMessagesRequest(group_id=group_id, **values))


async def erase(world, actor, group_id, message_id) -> None:
    await world.call(actor, "DeleteChatMessage", g.DeleteChatMessageRequest(group_id=group_id, message_id=message_id))


def texts(reply) -> list[str]:
    return [m.text for m in reply.messages]


async def test_every_member_reads_the_messages_in_order(world):
    group_id, (owner, member) = await world.group_of(2)
    assert (await read(world, member, group_id)) == g.ListChatMessagesResponse()
    first = await send(world, owner, group_id, "  Who brings\nwater? ")
    second = await send(world, member, group_id, "Me 🙂")
    assert (first.text, first.sequence, first.change, first.account_id) == ("Who brings\nwater?", 1, 1, owner)
    reply = await read(world, owner, group_id)
    assert list(reply.messages) == [first, second]
    assert (reply.latest_change, reply.more) == (2, False)


async def test_older_messages_come_page_by_page(world):
    group_id, (owner, _) = await world.group_of(2)
    for n in range(5):
        await send(world, owner, group_id, str(n))
    newest = await read(world, owner, group_id, page_size=2)
    assert (texts(newest), newest.more, newest.latest_change) == (["3", "4"], True, 5)
    older = await read(world, owner, group_id, page_size=2, before_sequence=newest.messages[0].sequence)
    assert (texts(older), older.more) == (["1", "2"], True)
    last = await read(world, owner, group_id, page_size=2, before_sequence=older.messages[0].sequence)
    assert (texts(last), last.more) == (["0"], False)


async def test_an_open_conversation_gets_only_what_changed(world):
    group_id, (owner, member) = await world.group_of(2)
    start = await read(world, member, group_id)
    first = await send(world, owner, group_id, "one")
    await send(world, owner, group_id, "two")
    page = await read(world, member, group_id, after_change=start.latest_change, page_size=1)
    assert (texts(page), page.latest_change, page.more) == (["one"], 1, True)
    page = await read(world, member, group_id, after_change=page.latest_change)
    assert (texts(page), page.latest_change, page.more) == (["two"], 2, False)
    await erase(world, owner, group_id, first.message_id)
    await erase(world, owner, group_id, first.message_id)
    page = await read(world, member, group_id, after_change=2)
    assert [(m.message_id, m.sequence, m.change, m.deleted, m.text) for m in page.messages] == [
        (first.message_id, 1, 3, True, "")]
    assert await read(world, member, group_id, after_change=3) == g.ListChatMessagesResponse(latest_change=3)
    assert [m.deleted for m in (await read(world, member, group_id)).messages] == [True, False], "it keeps its place"


async def test_a_message_sent_twice_appears_once_and_a_deleted_one_leaves_no_text(world, fails):
    group_id, (owner, member) = await world.group_of(2)
    sent = await asyncio.gather(*(asyncio.create_task(send(world, owner, group_id, "Hi", "key-1")) for _ in range(4)))
    assert len({m.message_id for m in sent}) == 1
    with fails("ABORTED", "IDEMPOTENCY_KEY_REUSED"):
        await send(world, owner, group_id, "Other", "key-1")
    await send(world, member, group_id, "Hi", "key-1")
    assert len((await read(world, owner, group_id)).messages) == 2
    await erase(world, owner, group_id, sent[0].message_id)
    assert (await send(world, owner, group_id, "Hi", "key-1")).deleted, "a late repeat does not bring it back"
    async with world.sessions() as session:
        assert await session.scalar(select(ChatMessage.text).where(
            ChatMessage.message_id == uuid.UUID(sent[0].message_id))) is None


async def test_messages_sent_at_the_same_moment_are_all_found_by_change(world):
    group_id, people = await world.group_of(4)
    await asyncio.gather(*(asyncio.create_task(send(world, p, group_id, f"{p}{n}")) for p in people for n in range(5)))
    reply = await read(world, people[0], group_id, after_change=0)
    assert [m.change for m in reply.messages] == list(range(1, 21))


async def test_strangers_and_former_members_see_and_send_nothing(world, fails):
    group_id, (owner, _, former) = await world.group_of(3)
    message = await send(world, former, group_id)
    await world.remove(owner, group_id, former)
    for person in (former, world.person()):
        for attempt in (send(world, person, group_id), read(world, person, group_id),
                        erase(world, person, group_id, message.message_id)):
            with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
                await attempt


async def test_only_the_author_deletes_and_only_in_the_right_group(world, fails):
    group_id, (owner, member) = await world.group_of(2)
    other, (stranger, _) = await world.group_of(2)
    message = await send(world, member, group_id)
    for actor, group, target in ((owner, group_id, message.message_id), (stranger, other, message.message_id),
                                 (member, group_id, "x"), (member, group_id, str(uuid.uuid4()))):
        with fails("NOT_FOUND"):
            await erase(world, actor, group, target)
    assert texts(await read(world, owner, group_id)) == ["Hello"]


async def test_a_group_that_became_too_small_can_still_read_and_delete(world, fails):
    group_id, (owner, member) = await world.group_of(2)
    message = await send(world, owner, group_id)
    await world.remove(owner, group_id, member)
    with fails("FAILED_PRECONDITION", "GROUP_NOT_ACTIVE"):
        await send(world, owner, group_id)
    assert texts(await read(world, owner, group_id)) == ["Hello"]
    await erase(world, owner, group_id, message.message_id)


@pytest.mark.parametrize("text", ["", "  \n ", "x" * 2001, "a\x00b"])
async def test_bad_texts_are_refused(world, fails, text):
    group_id, (owner, _) = await world.group_of(2)
    with fails("INVALID_ARGUMENT"):
        await send(world, owner, group_id, text)
    assert (await send(world, owner, group_id, "x" * 2000)).sequence == 1


async def test_bad_questions_are_refused(world, fails):
    group_id, (owner, _) = await world.group_of(2)
    for values in ({"page_size": -1}, {"after_change": 0, "before_sequence": 5}):
        with fails("INVALID_ARGUMENT"):
            await read(world, owner, group_id, **values)


async def test_nobody_floods_a_group(world, fails, monkeypatch):
    monkeypatch.setattr(chat_api, "SEND_LIMIT", 2)
    group_id, (owner, member) = await world.group_of(2)
    await send(world, owner, group_id)
    await send(world, owner, group_id, key="last")
    with fails("RESOURCE_EXHAUSTED"):
        await send(world, owner, group_id)
    await send(world, owner, group_id, key="last")
    await send(world, member, group_id)


async def test_a_deleted_account_leaves_no_text_and_no_presence(world):
    group_id, (owner, member) = await world.group_of(2)
    left, (other_owner, _, former) = await world.group_of(3)
    await send(world, member, group_id, "secret")
    await send(world, owner, group_id, "stays")
    await world.call(member, "ReportPresence", g.ReportPresenceRequest())
    await delete_account(world, member)
    reply = await read(world, owner, group_id)
    assert [(m.text, m.deleted) for m in reply.messages] == [("", True), ("stays", False)]
    assert reply.latest_change == 3
    async with world.sessions() as session:
        assert await session.get(Presence, member) is None
    # Also where the person was a member only earlier.
    await send(world, former, left, "old")
    await world.remove(other_owner, left, former)
    await delete_account(world, former)
    assert texts(await read(world, other_owner, left)) == [""]


async def test_the_owner_chooses_and_removes_the_pictures(world, fails):
    group_id, (owner, member) = await world.group_of(2)
    before = await world.get(owner, group_id)
    assert (before.picture_photo_id, before.banner_photo_id) == ("", "")
    picture, banner = str(uuid.uuid4()), str(uuid.uuid4())

    async def change(actor, version, **values):
        return (await world.call(actor, "UpdateGroup", g.UpdateGroupRequest(
            group_id=group_id, expected_version=version, **values))).group

    group = await change(owner, before.version, picture_photo_id=picture, banner_photo_id=banner)
    assert (group.picture_photo_id, group.banner_photo_id) == (picture, banner)
    assert await world.get(member, group_id) == group
    with fails("INVALID_ARGUMENT"):
        await change(owner, group.version, picture_photo_id="x")
    with fails("PERMISSION_DENIED"):
        await change(member, group.version, picture_photo_id="")
    group = await change(owner, group.version, picture_photo_id="")
    assert (group.picture_photo_id, group.banner_photo_id) == ("", banner)


async def test_members_see_who_has_the_app_open(world):
    group_id, (owner, member) = await world.group_of(2)

    async def seen():
        reply = await world.call(owner, "ListMembers", g.ListMembersRequest(group_id=group_id))
        return {m.account_id: m for m in reply.members}

    assert not any(m.online or m.HasField("last_seen_time") for m in (await seen()).values())
    await world.call(member, "ReportPresence", g.ReportPresenceRequest())
    await world.call(member, "ReportPresence", g.ReportPresenceRequest())
    now = await seen()
    assert (now[member].online, now[owner].online) == (True, False)
    async with world.sessions.begin() as session:
        await session.execute(update(Presence).where(Presence.account_id == member).values(
            last_seen_time=func.now() - dt.timedelta(minutes=5)))
    later = (await seen())[member]
    assert not later.online and later.HasField("last_seen_time")
