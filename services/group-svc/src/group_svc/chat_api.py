"""RPC handlers of the group's conversation, and of who has the app open (CU-195, CU-197, CU-229, CU-241 to
CU-244). The data is in chat.py."""
from __future__ import annotations

import datetime as dt
import uuid
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert

from circleup.common.v1 import actions_pb2
from circleup.group.v1 import group_pb2
from circleup_grpc import Conflict, FailedPrecondition, InvalidArgument, NotFound, ResourceExhausted, current_actor
from circleup_grpc.context import idempotency_key_var

from . import blocks, unread
from .base import Methods
from .chat import empty, latest_change, messages, one
from .models import MESSAGE_LENGTH, Block, ChatMessage, ChatReaction, Presence
from .paging import DEFAULT_SIZE, MAXIMUM_SIZE
from .store import parse_id, storable

#: One person's messages in a group within a minute.
SEND_LIMIT = 60
#: Later, an answer could no longer fit the words above it.
EDIT_TIME = dt.timedelta(minutes=15)


def _check(text: str, photo_id: uuid.UUID | None) -> None:
    if not (0 if photo_id else 1) <= len(text) <= MESSAGE_LENGTH or not storable(text):
        raise InvalidArgument(f"text must be 1 to {MESSAGE_LENGTH} characters")


class ChatMethods(Methods):
    async def SendChatMessage(self, request, context):
        action = actions_pb2.ACTION_MESSAGE_SEND
        text, photo_id = request.text.strip(), parse_id(request.photo_id)
        if request.photo_id and photo_id is None:
            raise InvalidArgument("photo_id is not valid")
        _check(text, photo_id)
        key = idempotency_key_var.get()
        if not key:
            raise InvalidArgument("An Idempotency-Key is required")
        account_id, state = await self._require(request.group_id, action)
        group_id = state.group.group_id
        async with self._deps.sessions.begin() as session:
            await self._lock(session, group_id, account_id, action)
            mine = select(ChatMessage).where(ChatMessage.group_id == group_id, ChatMessage.account_id == account_id)
            sent = await session.scalar(mine.where(ChatMessage.send_key == key))
            if sent is not None:
                repeated = (sent.text, sent.photo_id, sent.reply_to) == (text, photo_id, parse_id(request.reply_to))
                # An edited or deleted one no longer says what was sent.
                if not repeated and sent.text is not None and sent.edit_time is None:
                    raise Conflict("This idempotency key was already used for a different request",
                                   reason="IDEMPOTENCY_KEY_REUSED")
                return group_pb2.SendChatMessageResponse(message=await self._chat_message(session, sent, account_id))
            recent = await session.scalar(select(func.count()).select_from(mine.where(
                ChatMessage.create_time > func.now() - dt.timedelta(minutes=1)).subquery()))
            if (recent or 0) >= SEND_LIMIT:
                raise ResourceExhausted("Too many messages. Wait a moment")
            answered = await self._visible_message(session, group_id, account_id, request.reply_to) if request.reply_to else None
            number = await latest_change(session, group_id) + 1
            row = ChatMessage(message_id=uuid.uuid4(), group_id=group_id, account_id=account_id, text=text,
                              sequence=number, change=number, send_key=key, photo_id=photo_id,
                              reply_to=answered.message_id if answered else None)
            session.add(row)
            await session.flush()
            await session.refresh(row)
            await unread.schedule(session, row)
            return group_pb2.SendChatMessageResponse(message=await self._chat_message(session, row, account_id))

    async def ListChatMessages(self, request, context):
        if request.page_size < 0:
            raise InvalidArgument("page_size must not be negative")
        size = min(request.page_size or DEFAULT_SIZE, MAXIMUM_SIZE)
        later, older = request.HasField("after_change"), request.HasField("before_sequence")
        if later and older:
            raise InvalidArgument("after_change and before_sequence cannot be used together")
        account_id, state = await self._require(request.group_id, actions_pb2.ACTION_GROUP_VIEW)
        query = select(ChatMessage).where(ChatMessage.group_id == state.group.group_id)
        async with self._deps.sessions() as session:
            # Read first: a message that arrives in between is then sent twice, never lost.
            latest = await latest_change(session, state.group.group_id)
            if later:
                query = query.where(ChatMessage.change > request.after_change).order_by(ChatMessage.change)
            else:
                if older:
                    query = query.where(ChatMessage.sequence < request.before_sequence)
                query = query.order_by(ChatMessage.sequence.desc())
            found = list(await session.scalars(query.limit(size + 1)))
            page, more = found[:size], len(found) > size
            if not later:
                page.reverse()
            shown = await messages(session, page, set(await session.scalars(blocks.blocked_by(account_id))))
        if later:
            latest = page[-1].change if page else max(latest, request.after_change)
        return group_pb2.ListChatMessagesResponse(messages=shown, latest_change=latest, more=more)

    async def EditChatMessage(self, request, context):
        action = actions_pb2.ACTION_MESSAGE_SEND
        text = request.text.strip()
        account_id, state = await self._require(request.group_id, action)
        group_id = state.group.group_id
        async with self._deps.sessions.begin() as session:
            await self._lock(session, group_id, account_id, action)
            row = await self._visible_message(session, group_id, account_id, request.message_id)
            if row.account_id != account_id:
                raise NotFound("This message was not found")
            _check(text, row.photo_id)
            if text != row.text:
                now = (await session.execute(select(func.clock_timestamp()))).scalar_one()
                if now - row.create_time > EDIT_TIME:
                    raise FailedPrecondition("A message can be edited for 15 minutes")
                row.text, row.edit_time, row.change = text, now, await latest_change(session, group_id) + 1
                await session.flush()
            return group_pb2.EditChatMessageResponse(message=await self._chat_message(session, row, account_id))

    async def SetChatReaction(self, request, context):
        action = actions_pb2.ACTION_MESSAGE_SEND
        if request.kind not in group_pb2.ChatReactionKind.values():
            raise InvalidArgument("kind is not known")
        kind = group_pb2.ChatReactionKind.Name(request.kind).removeprefix("CHAT_REACTION_KIND_") if request.kind else None
        account_id, state = await self._require(request.group_id, action)
        group_id = state.group.group_id
        async with self._deps.sessions.begin() as session:
            await self._lock(session, group_id, account_id, action)
            row = await self._visible_message(session, group_id, account_id, request.message_id)
            mine: dict[str, Any] = {"message_id": row.message_id, "account_id": account_id}
            if kind != await session.scalar(select(ChatReaction.kind).filter_by(**mine)):
                await session.execute(delete(ChatReaction).filter_by(**mine))
                if kind:
                    await session.execute(insert(ChatReaction).values(**mine, kind=kind))
                row.change = await latest_change(session, group_id) + 1
                await session.flush()
            return group_pb2.SetChatReactionResponse(message=await self._chat_message(session, row, account_id))

    @staticmethod
    async def _visible_message(session, group_id: uuid.UUID, reader: str, message_id: str) -> ChatMessage:
        """A message that ``reader`` can see. Deleted ones, those of blocked people and those of other groups do not exist."""
        key = parse_id(message_id)
        row = await session.get(ChatMessage, key) if key else None
        if row is None or row.group_id != group_id or row.text is None or await session.scalar(
                blocks.blocked_by(reader).where(Block.blocked_account_id == row.account_id)):
            raise NotFound("This message was not found")
        return row

    @staticmethod
    async def _chat_message(session, row: ChatMessage, reader: str) -> group_pb2.ChatMessage:
        return await one(session, row, set(await session.scalars(blocks.blocked_by(reader))))

    async def DeleteChatMessage(self, request, context):
        """Also in a group that is too small to write in. Repeating it changes nothing."""
        action = actions_pb2.ACTION_GROUP_VIEW
        account_id, state = await self._require(request.group_id, action)
        group_id, message_id = state.group.group_id, parse_id(request.message_id)
        async with self._deps.sessions.begin() as session:
            await self._lock(session, group_id, account_id, action)
            row = await session.get(ChatMessage, message_id) if message_id else None
            # The same answer for somebody else's message: it is not the caller's to delete.
            if row is None or row.group_id != group_id or row.account_id != account_id:
                raise NotFound("This message was not found")
            if row.text is not None:
                await empty(session, [row])
                row.change = await latest_change(session, group_id) + 1
        return group_pb2.DeleteChatMessageResponse()

    async def MarkChatRead(self, request, context):
        if request.sequence < 0:
            raise InvalidArgument("sequence must not be negative")
        account_id, state = await self._require(request.group_id, actions_pb2.ACTION_GROUP_VIEW)
        group_id = state.group.group_id
        async with self._deps.sessions.begin() as session:
            # Nobody has seen what does not exist yet.
            await unread.mark(session, group_id, account_id, min(request.sequence, await latest_change(session, group_id)))
        return group_pb2.MarkChatReadResponse()

    async def ListUnreadChats(self, request, context):
        async with self._deps.sessions() as session:
            found = await unread.counts(session, current_actor().account_id)
        return group_pb2.ListUnreadChatsResponse(chats=[
            group_pb2.UnreadChat(group_id=str(group_id), count=count) for group_id, count in sorted(found.items())])

    async def ReportPresence(self, request, context):
        async with self._deps.sessions.begin() as session:
            await session.execute(insert(Presence).values(account_id=current_actor().account_id).on_conflict_do_update(
                index_elements=[Presence.account_id], set_={"last_seen_time": func.now()}))
        return group_pb2.ReportPresenceResponse()
