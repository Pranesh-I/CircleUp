"""What Group does after an account was deleted (OPEN-18): end its memberships and pass on the groups it owned.

A group goes to the longest-standing eligible member. Who is eligible only Identity knows, so each owned group is a
stored job: while Identity cannot answer, the group keeps its owner and the decision waits. It is never guessed.
Group reports the account as erased once it is a member nowhere. Old memberships, reports and audit entries keep its ID.
"""
from __future__ import annotations

import datetime as dt
import uuid
from collections.abc import Mapping
from itertools import batched

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.common.v1 import events_pb2
from circleup.group.v1 import group_pb2
from circleup_events import Handler, Job
from circleup_events.jobs import JobHandler
from circleup_grpc import Conflict

from . import blocks, chat, lifecycle
from .identity import Check, IdentityClient, is_active
from .invitations import WITHDRAWN
from .models import ChatMessage, ChatReaction, ChatRead, Invitation, InvitationAttempt, Membership, Presence, jobs, messaging
from .store import CURRENT, State, Store

SUCCESSION_JOB = "pass_on_group"
REASON = "ACCOUNT_DELETED"
#: The largest batch that Identity answers.
BATCH = 500


class Succession:
    def __init__(self, store: Store, identity: IdentityClient) -> None:
        self._store, self._identity = store, identity

    def event_handlers(self) -> Mapping[str, Handler]:
        return {"account_deleted": Handler(apply=self.account_deleted, repeat=self.account_deleted)}

    def job_handlers(self) -> Mapping[str, JobHandler]:
        return {SUCCESSION_JOB: self.pass_on}

    async def account_deleted(self, session: AsyncSession, event: events_pb2.DomainEvent) -> None:
        """Ends every membership that is not an ownership, and has the owned groups passed on. Repeating it is safe."""
        account_id = event.account_deleted.account_id
        await session.execute(update(Invitation).where(
            Invitation.inviter_account_id == account_id, Invitation.status == "PENDING").values(**WITHDRAWN))
        await session.execute(delete(InvitationAttempt).where(InvitationAttempt.account_id == account_id))
        await session.execute(delete(Presence).where(Presence.account_id == account_id))
        await session.execute(delete(ChatRead).where(ChatRead.account_id == account_id))
        await blocks.forget(session, account_id)
        # Also groups left long ago, because of the messages and reactions there. Always in the same order,
        # so that two deletions cannot block each other.
        group_ids = sorted(set(await session.scalars(select(Membership.group_id).where(
            Membership.account_id == account_id, CURRENT).union(
                select(ChatMessage.group_id).where(ChatMessage.account_id == account_id, ChatMessage.text.is_not(None)),
                select(ChatMessage.group_id).join(ChatReaction, ChatReaction.message_id == ChatMessage.message_id)
                .where(ChatReaction.account_id == account_id)))))
        for group_id in group_ids:
            state = await self._store.state(session, group_id, lock=True)
            await chat.erase(session, group_id, account_id)
            member = await self._member(session, group_id, account_id)
            if state is None or member is None:
                continue  # removed at the same moment
            if state.owner_account_id != account_id:
                await lifecycle.end(self._store, session, state, member, REASON)
                continue
            now = (await session.execute(select(func.now()))).scalar_one()
            await jobs.schedule(session, SUCCESSION_JOB, str(member.membership_id), now,
                                {"group_id": str(group_id), "account_id": account_id, "event_id": event.event_id})
        await _report(session, account_id, event.event_id)

    async def pass_on(self, session: AsyncSession, job: Job) -> None:
        await self._pass_on(session, job)
        await _report(session, job.payload["account_id"], job.payload["event_id"])

    async def _pass_on(self, session: AsyncSession, job: Job) -> None:
        group_id, account_id = uuid.UUID(job.payload["group_id"]), job.payload["account_id"]
        before = await self._store.state(session, group_id)
        if before is None or not _owned(before, account_id):
            return
        version, ages = before.group.version, before.current.join_ages
        successor = await self._successor(session, group_id, account_id, ages)
        # Read again under the lock. Identity was asked without it, so nobody waited for the answer.
        session.expire_all()
        state = await self._store.state(session, group_id, lock=True)
        if state is None or not _owned(state, account_id):
            return
        if (state.group.version, state.current.join_ages) != (version, ages):
            raise Conflict("The group changed at the same moment")  # the job runs again
        leaving = await self._member(session, group_id, account_id)
        if successor is None or leaving is None:
            await lifecycle.close(self._store, session, state)
            return
        state.group.owner_membership_id = successor
        await lifecycle.end(self._store, session, state, leaving, REASON)

    async def _successor(self, session: AsyncSession, group_id: uuid.UUID, leaving: str,
                         ages: tuple[int | None, int | None]) -> uuid.UUID | None:
        """The longest-standing eligible member's membership. On a tie the lower account ID."""
        members = [(m.join_time, m.account_id, m.membership_id)
                   for m in await self._store.members(session, group_id) if m.account_id != leaving]
        for batch in batched(sorted(members), BATCH):
            answers = await self._identity.check_many(
                [Check(account_id=account_id, minimum_age=ages[0], maximum_age=ages[1]) for _, account_id, _ in batch])
            for (_, _, membership_id), answer in zip(batch, answers, strict=True):
                if is_active(answer) and answer.age_eligible:
                    return membership_id
        return None

    async def _member(self, session: AsyncSession, group_id: uuid.UUID, account_id: str) -> Membership | None:
        return (await session.scalars(select(Membership).where(
            Membership.group_id == group_id, Membership.account_id == account_id, CURRENT))).one_or_none()


async def _report(session: AsyncSession, account_id: str, event_id: str) -> None:
    """Tell Identity that this service is done, unless the account is still a member somewhere."""
    await session.flush()
    # Two owned groups can be passed on at the same moment. The second one waits here and then sees the first one's result.
    await session.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(f"erased:{account_id}", 0))))
    if await session.scalar(select(func.count()).select_from(Membership).where(Membership.account_id == account_id, CURRENT)):
        return
    report = events_pb2.AccountDataErased(account_id=account_id, deletion_event_id=event_id,
                                          outcome=events_pb2.ERASURE_OUTCOME_ERASED)
    report.erase_time.FromDatetime(dt.datetime.now(dt.timezone.utc))
    await messaging.publish(session, report)


def _owned(state: State, account_id: str) -> bool:
    return state.owner_account_id == account_id and state.status != group_pb2.GROUP_STATUS_CLOSED
