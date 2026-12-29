"""RPC handlers of the group's conversation, and of who has the app open (CU-195, CU-197, CU-229). The data is in chat.py."""
from __future__ import annotations

import datetime as dt
import uuid

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert

from circleup.common.v1 import actions_pb2
from circleup.group.v1 import group_pb2
from circleup_grpc import Conflict, InvalidArgument, NotFound, ResourceExhausted, current_actor
from circleup_grpc.context import idempotency_key_var

from . import blocks, unread
from .base import Methods
from .chat import latest_change, message
from .models import MESSAGE_LENGTH, ChatMessage, Presence
from .paging import DEFAULT_SIZE, MAXIMUM_SIZE
from .store import parse_id, storable

#: One person's messages in a group within a minute.
SEND_LIMIT = 60


class ChatMethods(Methods):
    async def SendChatMessage(self, request, context):
        action = actions_pb2.ACTION_MESSAGE_SEND
        text = request.text.strip()
        if not 1 <= len(text) <= MESSAGE_LENGTH or not storable(text):
            raise InvalidArgument(f"text must be 1 to {MESSAGE_LENGTH} characters")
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
                if sent.text not in (None, text):
                    raise Conflict("This idempotency key was already used for a different request",
                                   reason="IDEMPOTENCY_KEY_REUSED")
                return group_pb2.SendChatMessageResponse(message=message(sent))
            recent = await session.scalar(select(func.count()).select_from(mine.where(
                ChatMessage.create_time > func.now() - dt.timedelta(minutes=1)).subquery()))
            if (recent or 0) >= SEND_LIMIT:
                raise ResourceExhausted("Too many messages. Wait a moment")
            number = await latest_change(session, group_id) + 1
            row = ChatMessage(message_id=uuid.uuid4(), group_id=group_id, account_id=account_id, text=text,
                              sequence=number, change=number, send_key=key)
            session.add(row)
            await session.flush()
            await session.refresh(row)
            await unread.schedule(session, row)
            return group_pb2.SendChatMessageResponse(message=message(row))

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
            blocked = set(await session.scalars(blocks.blocked_by(account_id)))
        page, more = found[:size], len(found) > size
        if later:
            latest = page[-1].change if page else max(latest, request.after_change)
        else:
            page.reverse()
        return group_pb2.ListChatMessagesResponse(messages=[message(m, blocked) for m in page], latest_change=latest, more=more)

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
                row.text, row.change = None, await latest_change(session, group_id) + 1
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
