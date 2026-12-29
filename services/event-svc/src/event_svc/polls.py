"""Polls: a question to the group, one vote for each member, and perhaps an event from the result (CU-230).

Group's rules for events apply: who may plan an event may ask, and who may answer an event may vote.
"""
from __future__ import annotations

import uuid
from collections import Counter
from collections.abc import Collection, Sequence
from typing import TYPE_CHECKING

from sqlalchemy import delete, select, tuple_, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.common.v1 import actions_pb2
from circleup.event.v1 import event_pb2 as e
from circleup.event.v1 import event_pb2_grpc
from circleup_grpc import FailedPrecondition, InvalidArgument, NotFound, PermissionDenied, current_actor

from . import paging, store, values
from .group import Access
from .models import OPTION_LENGTH, QUESTION_LENGTH, Event, Poll, PollOption, PollVote, idempotency

if TYPE_CHECKING:
    from .app import Dependencies

LEAST_OPTIONS, MOST_OPTIONS = 2, 10


def _line(value: str, name: str, length: int) -> str:
    value = values.text(value.strip(), name, length)
    if not value or not value.isprintable():
        raise InvalidArgument(f"{name} must have 1 to {length} printable characters")
    return value


async def find(session: AsyncSession, group_id: str, poll_id: str, *, lock: bool = False) -> Poll:
    """The group's poll as it is now. ``lock``: to close it. Otherwise it cannot be closed meanwhile."""
    group, poll = store.parse_id(group_id), store.parse_id(poll_id)
    found = await session.scalar(select(Poll).where(Poll.poll_id == poll, Poll.group_id == group).with_for_update(
        read=not lock).execution_options(populate_existing=True)) if group and poll else None
    if found is None:
        raise NotFound("There is no such poll in this group")
    return found


def _require_own(poll: Poll, account_id: str, access: Access) -> None:
    if not access.is_owner and poll.creator_account_id != account_id:
        raise PermissionDenied("Only the poll's creator or the group's owner may do this")


async def for_event(session: AsyncSession, request: e.CreateEventRequest, account_id: str, access: Access) -> Poll:
    """A closed poll whose result may become an event now, locked."""
    poll = await find(session, request.group_id, request.poll_id, lock=True)
    _require_own(poll, account_id, access)
    if poll.close_time is None:
        raise FailedPrecondition("Close the poll first")
    if poll.event_id is not None:
        raise FailedPrecondition("There is already an event from this poll")
    return poll


async def view(session: AsyncSession, polls: Sequence[Poll], account_id: str, members: Collection[str]) -> list[e.Poll]:
    """Polls as ``account_id`` sees them. The votes of people who have left are not counted."""
    options: dict[uuid.UUID, list[PollOption]] = {poll.poll_id: [] for poll in polls}
    for option in await session.scalars(select(PollOption).where(PollOption.poll_id.in_(options)).order_by(PollOption.position)):
        options[option.poll_id].append(option)
    votes: Counter[uuid.UUID] = Counter()
    mine: dict[uuid.UUID, uuid.UUID] = {}
    for poll_id, voter, option_id in await session.execute(select(
            PollVote.poll_id, PollVote.account_id, PollVote.option_id).where(
            PollVote.poll_id.in_(options), PollVote.account_id.in_(members))):
        votes[option_id] += 1
        if voter == account_id:
            mine[poll_id] = option_id
    seen = []
    for poll in polls:
        most = max(votes[o.option_id] for o in options[poll.poll_id])
        seen.append(e.Poll(
            poll_id=str(poll.poll_id), group_id=str(poll.group_id), question=poll.question,
            options=[e.PollOption(option_id=str(o.option_id), text=o.text, votes=votes[o.option_id])
                     for o in options[poll.poll_id]],
            creator_account_id=poll.creator_account_id or "", closed=poll.close_time is not None,
            create_time=store.stamp(poll.create_time), my_option_id=str(mine.get(poll.poll_id, "")),
            leading_option_ids=[str(o.option_id) for o in options[poll.poll_id] if most and votes[o.option_id] == most],
            event_id=str(poll.event_id or "")))
    return seen


async def forget(session: AsyncSession, account_id: str) -> None:
    """After an account was deleted: its votes go, its polls stay without their creator."""
    await session.execute(update(Poll).where(Poll.creator_account_id == account_id).values(creator_account_id=None)
                          .execution_options(synchronize_session=False))
    await session.execute(delete(PollVote).where(PollVote.account_id == account_id))


async def became(session: AsyncSession, poll: Poll, event: Event) -> None:
    poll.event_id = event.event_id
    await session.flush()


class PollMethods(event_pb2_grpc.EventServiceServicer):
    _deps: Dependencies

    async def CreatePoll(self, request, context):
        account_id = current_actor().account_id
        question = _line(request.question, "question", QUESTION_LENGTH)
        texts = [_line(text, "option", OPTION_LENGTH) for text in request.options]
        if not LEAST_OPTIONS <= len(texts) <= MOST_OPTIONS or len({text.casefold() for text in texts}) != len(texts):
            raise InvalidArgument(f"A poll needs {LEAST_OPTIONS} to {MOST_OPTIONS} different options")
        access = await self._deps.group.authorize(account_id, request.group_id, actions_pb2.ACTION_EVENT_CREATE)
        group_id = uuid.UUID(request.group_id)

        async def create() -> e.CreatePollResponse:
            poll = Poll(poll_id=uuid.uuid4(), group_id=group_id, creator_account_id=account_id, question=question,
                        create_time=store.now())
            session.add(poll)
            await session.flush()
            session.add_all(PollOption(option_id=uuid.uuid4(), poll_id=poll.poll_id, position=n, text=text)
                            for n, text in enumerate(texts))
            await session.flush()
            return e.CreatePollResponse(poll=(await view(session, [poll], account_id, access.members))[0])

        async with self._deps.sessions.begin() as session:
            return await idempotency.run(session, request, e.CreatePollResponse, create, group_id=str(group_id))

    async def ListPolls(self, request, context):
        account_id, size = current_actor().account_id, paging.size(request.page_size)
        after = paging.after_event(request.page_token)
        access = await self._deps.group.authorize(account_id, request.group_id, actions_pb2.ACTION_EVENT_VIEW)
        query = select(Poll).where(Poll.group_id == uuid.UUID(request.group_id))
        if after:
            query = query.where(tuple_(Poll.create_time, Poll.poll_id) < after)
        async with self._deps.sessions() as session:
            found = list(await session.scalars(query.order_by(Poll.create_time.desc(), Poll.poll_id.desc()).limit(size + 1)))
            more, found = len(found) > size, found[:size]
            seen = await view(session, found, account_id, access.members)
        return e.ListPollsResponse(polls=seen, next_page_token=paging.token(
            found[-1].create_time.isoformat(), str(found[-1].poll_id)) if more else "")

    async def VotePoll(self, request, context):
        account_id, option_id = current_actor().account_id, store.parse_id(request.option_id)
        if request.option_id and option_id is None:
            raise NotFound("There is no such option in this poll")
        access = await self._deps.group.authorize(account_id, request.group_id, actions_pb2.ACTION_EVENT_RSVP)

        async def vote() -> e.VotePollResponse:
            poll = await find(session, request.group_id, request.poll_id)
            if poll.close_time is not None:
                raise FailedPrecondition("The poll is closed")
            if option_id is None:
                await session.execute(delete(PollVote).where(PollVote.poll_id == poll.poll_id, PollVote.account_id == account_id))
            else:
                option = await session.get(PollOption, option_id)
                if option is None or option.poll_id != poll.poll_id:
                    raise NotFound("There is no such option in this poll")
                await session.execute(insert(PollVote).values(
                    poll_id=poll.poll_id, account_id=account_id, option_id=option_id).on_conflict_do_update(
                    index_elements=[PollVote.poll_id, PollVote.account_id], set_={"option_id": option_id}))
            return e.VotePollResponse(poll=(await view(session, [poll], account_id, access.members))[0])

        async with self._deps.sessions.begin() as session:
            return await idempotency.run(session, request, e.VotePollResponse, vote, group_id=str(uuid.UUID(request.group_id)))

    async def ClosePoll(self, request, context):
        account_id = current_actor().account_id
        # Like cancelling an event: also in a pending or restricted group.
        access = await self._deps.group.authorize(account_id, request.group_id, actions_pb2.ACTION_EVENT_UPDATE)
        async with self._deps.sessions.begin() as session:
            poll = await find(session, request.group_id, request.poll_id, lock=True)
            _require_own(poll, account_id, access)
            if poll.close_time is None:
                poll.close_time = store.now()
                await session.flush()
            return e.ClosePollResponse(poll=(await view(session, [poll], account_id, access.members))[0])
