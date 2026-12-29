"""CU-229: how many messages somebody has not seen, and who is told about a new one."""
from __future__ import annotations

import datetime as dt
import uuid

from sqlalchemy import func, select, update
from test_chat import erase, send
from test_ownership import delete_account

from circleup.group.v1 import group_pb2 as g
from circleup.notification.v1 import notification_pb2 as n
from group_svc.models import ChatMessage, ChatRead, jobs
from group_svc.unread import ANNOUNCE


async def unread(world, person) -> dict[str, int]:
    reply = await world.call(person, "ListUnreadChats", g.ListUnreadChatsRequest())
    return {chat.group_id: chat.count for chat in reply.chats}


async def mark(world, person, group_id, sequence) -> None:
    await world.call(person, "MarkChatRead", g.MarkChatReadRequest(group_id=group_id, sequence=sequence))


async def block(world, person, other) -> None:
    await world.call(person, "BlockAccount", g.BlockAccountRequest(blocked_account_id=other))


async def announced(world, group_id) -> list[list[str]]:
    """Run the jobs of this group as after their delay. Whom each notification so far went to."""
    async with world.sessions.begin() as session:
        mine = [str(i) for i in await session.scalars(select(ChatMessage.message_id).where(
            ChatMessage.group_id == uuid.UUID(group_id)))]
        await session.execute(update(jobs.table).where(jobs.table.c.name == ANNOUNCE, jobs.table.c.key.in_(mine),
                                                       jobs.table.c.finish_time.is_(None)).values(due_time=func.now()))
    await world.work()
    return [list(r.account_ids) for r in world.notification.notices if r.group_id == group_id]


async def test_messages_of_others_count_until_they_are_seen(world):
    group_id, (owner, member) = await world.group_of(2)
    assert await unread(world, member) == {}
    first = await send(world, owner, group_id)
    last = await send(world, owner, group_id)
    await send(world, member, group_id, "mine")
    assert (await unread(world, member), await unread(world, owner)) == ({group_id: 2}, {group_id: 1})
    await mark(world, member, group_id, first.sequence)
    assert await unread(world, member) == {group_id: 1}
    await mark(world, member, group_id, last.sequence)
    await mark(world, member, group_id, first.sequence)
    assert await unread(world, member) == {}, "an earlier place changes nothing"


async def test_a_place_that_does_not_exist_yet_hides_no_later_message(world, fails):
    group_id, (owner, member) = await world.group_of(2)
    await send(world, owner, group_id)
    await mark(world, member, group_id, 1_000_000)
    await send(world, owner, group_id)
    assert await unread(world, member) == {group_id: 1}
    with fails("INVALID_ARGUMENT"):
        await mark(world, member, group_id, -1)


async def test_deleted_messages_and_those_from_before_joining_do_not_count(world):
    group_id, (owner, member) = await world.group_of(2)
    message = await send(world, owner, group_id)
    late = world.person()
    await world.accept(late, await world.invite(owner, group_id))
    assert (await unread(world, member), await unread(world, late)) == ({group_id: 1}, {})
    await erase(world, owner, group_id, message.message_id)
    assert await unread(world, member) == {}


async def test_the_count_stops_at_a_hundred(world):
    group_id, (owner, member) = await world.group_of(2)
    async with world.sessions.begin() as session:
        session.add_all(ChatMessage(message_id=uuid.uuid4(), group_id=uuid.UUID(group_id), account_id=owner, text="x",
                                    sequence=i, change=i, send_key=str(i)) for i in range(1, 131))
    assert await unread(world, member) == {group_id: 100}


async def test_strangers_and_former_members_have_nothing_unread(world, fails):
    group_id, (owner, member) = await world.group_of(2)
    await send(world, owner, group_id)
    await world.remove(owner, group_id, member)
    assert await unread(world, member) == {}
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await mark(world, member, group_id, 1)


async def test_every_message_is_announced_to_everybody_who_has_not_seen_it(world):
    group_id, (owner, reader, away) = await world.group_of(3)
    first = await send(world, owner, group_id, "hello there")
    await mark(world, reader, group_id, first.sequence)  # has the conversation open
    assert await announced(world, group_id) == [[away]]
    notice = next(r for r in world.notification.notices if r.group_id == group_id)
    group = (await world.call(owner, "GetGroup", g.GetGroupRequest(group_id=group_id))).group
    assert (notice.kind, dict(notice.data)) == (n.NOTIFICATION_KIND_CHAT_MESSAGE, {
        "group_id": group_id, "group_name": group.name, "author_name": world.identity.people[owner].name, "text": "hello there"})
    await send(world, owner, group_id)
    assert await announced(world, group_id) == [[away], sorted([reader, away])], "also those who were told before"


async def test_a_long_message_is_shortened_and_a_missing_name_holds_nothing_up(world):
    group_id, (owner, member) = await world.group_of(2)
    await send(world, owner, group_id, "x" * 2000)
    world.identity.down = True
    assert await announced(world, group_id) == [[member]]
    data = next(r for r in world.notification.notices if r.group_id == group_id).data
    assert (data["text"], data["author_name"]) == ("x" * 199 + "…", "")


async def test_nobody_is_told_about_a_deleted_or_old_message(world):
    group_id, (owner, _) = await world.group_of(2)
    await erase(world, owner, group_id, (await send(world, owner, group_id)).message_id)
    await send(world, owner, group_id)
    async with world.sessions.begin() as session:
        await session.execute(update(ChatMessage).where(ChatMessage.group_id == uuid.UUID(group_id)).values(
            create_time=ChatMessage.create_time - dt.timedelta(hours=13)))
    assert await announced(world, group_id) == []


async def test_a_notification_is_repeated_while_notification_is_down(world):
    group_id, (owner, member) = await world.group_of(2)
    await send(world, owner, group_id)
    world.notification.down = True
    assert await announced(world, group_id) == []
    world.notification.down = False
    assert await announced(world, group_id) == [[member]]


async def test_a_blocked_person_neither_counts_nor_rings(world):
    group_id, (owner, member, other) = await world.group_of(3)
    await block(world, member, owner)
    await send(world, owner, group_id)
    assert (await unread(world, member), await unread(world, other)) == ({}, {group_id: 1})
    assert await announced(world, group_id) == [[other]]


async def test_a_deleted_account_leaves_no_trace(world):
    group_id, (owner, member) = await world.group_of(2)
    await send(world, owner, group_id)
    await mark(world, member, group_id, 1)
    await delete_account(world, member)
    async with world.sessions() as session:
        assert await session.scalar(select(func.count()).select_from(ChatRead).where(ChatRead.account_id == member)) == 0
