"""CU-241 to CU-244: answers, reactions, edited messages and photos in the conversation."""
from __future__ import annotations

import asyncio
import datetime as dt
import uuid

import pytest
from sqlalchemy import func, select, update
from test_blocks import block
from test_chat import erase, read, send
from test_ownership import delete_account

from circleup.group.v1 import group_pb2 as g
from group_svc.models import ChatMessage, ChatReaction

UP, HEART, NONE = g.CHAT_REACTION_KIND_THUMBS_UP, g.CHAT_REACTION_KIND_HEART, g.CHAT_REACTION_KIND_UNSPECIFIED


async def edit(world, actor, group_id, message_id, text) -> g.ChatMessage:
    return (await world.call(actor, "EditChatMessage", g.EditChatMessageRequest(
        group_id=group_id, message_id=message_id, text=text))).message


async def react(world, actor, group_id, message_id, kind=UP) -> g.ChatMessage:
    return (await world.call(actor, "SetChatReaction", g.SetChatReactionRequest(
        group_id=group_id, message_id=message_id, kind=kind))).message


def given(message) -> dict[int, list[str]]:
    return {r.kind: list(r.account_ids) for r in message.reactions}


async def test_an_answer_shows_the_message_it_answers_as_it_is_now(world):
    group_id, (owner, member) = await world.group_of(2)
    question = await send(world, owner, group_id, "What time?" + "x" * 300)
    answer = await send(world, member, group_id, "At 7", reply_to=question.message_id)
    assert answer.quote == g.ChatQuote(message_id=question.message_id, account_id=owner, text=question.text[:200])
    await edit(world, owner, group_id, question.message_id, "Where?")
    assert (await read(world, owner, group_id)).messages[1].quote.text == "Where?"
    await erase(world, owner, group_id, question.message_id)
    gone = (await read(world, owner, group_id)).messages[1]
    assert (gone.text, gone.quote) == ("At 7", g.ChatQuote(message_id=question.message_id)), "no words stay in the answer"


async def test_only_a_visible_message_of_the_same_group_can_be_answered(world, fails):
    group_id, (owner, member, rude) = await world.group_of(3)
    other, (elsewhere, _) = await world.group_of(2)
    foreign = await send(world, elsewhere, other)
    deleted = await send(world, owner, group_id)
    await erase(world, owner, group_id, deleted.message_id)
    hidden = await send(world, rude, group_id)
    await block(world, member, rude)
    for target in (foreign.message_id, deleted.message_id, hidden.message_id, str(uuid.uuid4()), "x"):
        with fails("NOT_FOUND"):
            await send(world, member, group_id, reply_to=target)
        with fails("NOT_FOUND"):
            await react(world, member, group_id, target)


async def test_an_answer_to_a_blocked_person_does_not_show_their_words(world):
    group_id, (owner, member, rude) = await world.group_of(3)
    bad = await send(world, rude, group_id, "rude")
    await react(world, rude, group_id, (await send(world, owner, group_id, "no", reply_to=bad.message_id)).message_id)
    await block(world, member, rude)
    seen = (await read(world, member, group_id)).messages[1]
    assert (seen.text, seen.quote.text, seen.quote.account_id, given(seen)) == ("no", "", "", {})
    assert given((await read(world, owner, group_id)).messages[1]) == {UP: [rude]}


async def test_everybody_has_one_reaction_for_each_message(world):
    group_id, (owner, member) = await world.group_of(2)
    message = await send(world, owner, group_id)
    first = await react(world, member, group_id, message.message_id)
    assert (given(first), first.sequence, first.change) == ({UP: [member]}, 1, 2)
    assert (await react(world, member, group_id, message.message_id)).change == 2, "a repeat changes nothing"
    assert given(await react(world, owner, group_id, message.message_id)) == {UP: [member, owner]}
    assert given(await react(world, member, group_id, message.message_id, HEART)) == {UP: [owner], HEART: [member]}
    news = await read(world, owner, group_id, after_change=1)
    assert [given(m) for m in news.messages] == [{UP: [owner], HEART: [member]}], "an open conversation learns about it"
    assert given(await react(world, member, group_id, message.message_id, NONE)) == {UP: [owner]}
    assert (await react(world, member, group_id, message.message_id, NONE)).change == 5
    unread = await world.call(member, "ListUnreadChats", g.ListUnreadChatsRequest())
    assert [c.count for c in unread.chats] == [1], "a reaction is not a new message"


async def test_reactions_at_the_same_moment_are_all_kept(world):
    group_id, people = await world.group_of(4)
    message = await send(world, people[0], group_id)
    await asyncio.gather(*(asyncio.create_task(react(world, person, group_id, message.message_id, kind))
                           for person in people for kind in (UP, HEART)))
    found = given((await read(world, people[0], group_id)).messages[0])
    assert sorted(p for some in found.values() for p in some) == sorted(people)


async def test_strangers_and_small_groups_cannot_react_or_edit(world, fails):
    group_id, (owner, member) = await world.group_of(2)
    message = await send(world, owner, group_id)
    with fails("INVALID_ARGUMENT"):
        await react(world, owner, group_id, message.message_id, 99)
    await world.remove(owner, group_id, member)
    for actor, code, reason in ((member, "PERMISSION_DENIED", "NOT_A_MEMBER"),
                                (owner, "FAILED_PRECONDITION", "GROUP_NOT_ACTIVE")):
        for attempt in (react(world, actor, group_id, message.message_id),
                        edit(world, actor, group_id, message.message_id, "x")):
            with fails(code, reason):
                await attempt


async def test_the_author_edits_for_fifteen_minutes(world, fails):
    group_id, (owner, member) = await world.group_of(2)
    message = await send(world, owner, group_id, "7 am", "key-1")
    assert not message.HasField("edit_time")
    changed = await edit(world, owner, group_id, message.message_id, " 7 pm ")
    assert (changed.text, changed.sequence, changed.change, changed.HasField("edit_time")) == ("7 pm", 1, 2, True)
    assert [m.text for m in (await read(world, member, group_id, after_change=1)).messages] == ["7 pm"]
    assert (await edit(world, owner, group_id, message.message_id, "7 pm")).change == 2, "a repeat changes nothing"
    assert (await send(world, owner, group_id, "7 am", "key-1")).text == "7 pm", "a late repeat of sending does not undo it"
    with fails("NOT_FOUND"):
        await edit(world, member, group_id, message.message_id, "mine")
    for text in ("", " ", "x" * 2001, "a\x00b"):
        with fails("INVALID_ARGUMENT"):
            await edit(world, owner, group_id, message.message_id, text)
    async with world.sessions.begin() as session:
        await session.execute(update(ChatMessage).where(ChatMessage.message_id == uuid.UUID(message.message_id)).values(
            create_time=func.now() - dt.timedelta(minutes=16)))
    with fails("FAILED_PRECONDITION"):
        await edit(world, owner, group_id, message.message_id, "too late")
    await erase(world, owner, group_id, message.message_id)
    with fails("NOT_FOUND"):
        await edit(world, owner, group_id, message.message_id, "back")


async def test_a_message_can_be_a_photo_with_or_without_words(world, fails):
    group_id, (owner, member) = await world.group_of(2)
    photo = str(uuid.uuid4())
    alone = await send(world, owner, group_id, "", "key-1", photo_id=photo)
    assert (alone.text, alone.photo_id, alone.deleted) == ("", photo, False)
    assert await send(world, owner, group_id, "", "key-1", photo_id=photo) == alone
    with fails("ABORTED", "IDEMPOTENCY_KEY_REUSED"):
        await send(world, owner, group_id, "", "key-1", photo_id=str(uuid.uuid4()))
    assert (await send(world, member, group_id, "The lake", photo_id=photo, reply_to=alone.message_id)).quote.photo_id == photo
    assert (await edit(world, owner, group_id, alone.message_id, "Look")).photo_id == photo
    assert (await edit(world, owner, group_id, alone.message_id, "")).text == "", "the photo is still there"
    for bad in ("x", "../1"):
        with fails("INVALID_ARGUMENT"):
            await send(world, owner, group_id, "Hi", photo_id=bad)
    unread = await world.call(member, "ListUnreadChats", g.ListUnreadChatsRequest())
    assert [c.count for c in unread.chats] == [1]


@pytest.mark.parametrize("ending", ["message", "account"])
async def test_a_deletion_leaves_nothing_behind(world, ending):
    group_id, (owner, member) = await world.group_of(2)
    first = await send(world, owner, group_id, "first")
    message = await send(world, member, group_id, "secret", photo_id=str(uuid.uuid4()), reply_to=first.message_id)
    await edit(world, member, group_id, message.message_id, "still secret")
    await react(world, owner, group_id, message.message_id)
    await react(world, member, group_id, first.message_id)
    if ending == "message":
        await erase(world, member, group_id, message.message_id)
    else:
        await delete_account(world, member)
    kept, gone = (await read(world, owner, group_id)).messages
    assert gone == g.ChatMessage(message_id=message.message_id, sequence=2, change=gone.change, account_id=member,
                                 create_time=message.create_time, deleted=True)
    assert given(kept) == ({UP: [member]} if ending == "message" else {})
    async with world.sessions() as session:
        row = await session.get(ChatMessage, uuid.UUID(message.message_id))
        assert (row.text, row.photo_id, row.reply_to, row.edit_time) == (None, None, None, None)
        left = await session.scalars(select(ChatReaction.message_id).where(ChatReaction.message_id.in_(
            [uuid.UUID(first.message_id), uuid.UUID(message.message_id)])))
        assert len(list(left)) == (1 if ending == "message" else 0)
    if ending == "account":
        news = await read(world, owner, group_id, after_change=5)
        assert {m.message_id for m in news.messages} == {first.message_id, message.message_id}, "open conversations learn it"
