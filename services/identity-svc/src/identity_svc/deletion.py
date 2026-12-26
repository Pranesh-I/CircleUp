"""Deleting one's own account (OPEN-09, OPEN-18). The whole process is in docs/domain-events.md, "Account deletion".

Access ends in the transaction that also erases what Identity knows about the person and announces the deletion. The
seven other services erase their part and report it. A daily job sends the same event again to those that have not.

One thing stays here until the sign-in at the identity provider is deleted: its ID, so that the person cannot come back
into a half-deleted account. Deleting it needs rights that this service does not have, see ``SignIns``.
"""
from __future__ import annotations

import datetime as dt
import logging
import uuid
from collections.abc import Mapping
from typing import Protocol

from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.common.v1 import events_pb2
from circleup.identity.v1 import identity_pb2 as pb
from circleup_events import Handler, Job
from circleup_events.contract import EVENT_TYPES
from circleup_events.jobs import JobHandler

from . import store
from .models import Account, Contact, Deletion, ErasureReport, Invitation, Membership, jobs, messaging
from .revocations import revoke_everywhere

#: The longest that erasing may take (OPEN-09).
ERASE_WITHIN = dt.timedelta(days=30)
REPEAT_AFTER = dt.timedelta(days=1)
#: From here on, every day that something is missing is logged as an error.
ALERT_BEFORE = dt.timedelta(days=7)
FOLLOW_UP, FINISH = "follow_up_deletion", "finish_deletion"
REASON = "ACCOUNT_DELETED"
GROUP = "group-svc"
#: Everybody who has to report.
SERVICES = frozenset(EVENT_TYPES["account_deleted"].consumers)

log = logging.getLogger("identity_svc.deletion")


class SignIns(Protocol):
    """The accounts at the identity provider."""

    async def delete(self, subject: str) -> bool:
        """Delete the sign-in, or find it gone. False: this has to be done by hand."""


class NoSignInAccess:
    """Used until this service may delete users at Cognito. An operator does it and confirms it, see operator.py."""

    async def delete(self, subject: str) -> bool:
        return False


async def delete_my_account(self, request: pb.DeleteMyAccountRequest, context) -> pb.DeleteMyAccountResponse:
    now = self.runtime.now()
    async with self.runtime.sessions.begin() as session:
        account = await store.caller(session, lock=True)
        due = now + ERASE_WITHIN
        event = events_pb2.AccountDeleted(account_id=str(account.id))
        event.delete_time.FromDatetime(now)
        event.erase_due_time.FromDatetime(due)
        event_id = await messaging.publish(session, event)
        session.add(Deletion(account_id=account.id, event_id=uuid.UUID(event_id), delete_time=now, erase_due_time=due))
        await revoke_everywhere(session, account.id, REASON)
        await _erase(session, account)
        await jobs.schedule(session, FOLLOW_UP, _key(event_id, 0), now + REPEAT_AFTER, {"event_id": event_id, "round": 0})
    reply = pb.DeleteMyAccountResponse()
    reply.deletion_due_time.FromDatetime(due)
    return reply


async def _erase(session: AsyncSession, account: Account) -> None:
    """Everything here that says who the person is. The row stays: other people's debts and groups name its ID."""
    # Invitations keep the address they were sent to, and this person accepted theirs with it.
    addresses = list((await session.execute(select(Contact.kind, Contact.address).where(
        Contact.account_id == account.id, Contact.verified_time.is_not(None)))).all())
    for kind, address in addresses:
        await session.execute(delete(Invitation).where(Invitation.kind == kind, Invitation.address == address))
    await session.execute(delete(Invitation).where(Invitation.accepted_by == account.id))
    await session.execute(delete(Contact).where(Contact.account_id == account.id))
    await session.execute(delete(Membership).where(Membership.account_id == account.id))
    account.status, account.display_name, account.avatar_url, account.date_of_birth = "DELETED", "", "", None
    account.platform_admin = False


def _key(event_id: str, number: int) -> str:
    # A job that ran does not run again, so every day has its own key.
    return f"{event_id}:{number}"


class Deletions:
    def __init__(self, sign_ins: SignIns | None = None) -> None:
        self._sign_ins = sign_ins or NoSignInAccess()

    def event_handlers(self) -> Mapping[str, Handler]:
        return {"account_data_erased": Handler(apply=self.reported)}

    def job_handlers(self) -> Mapping[str, JobHandler]:
        return {FOLLOW_UP: self.follow_up, FINISH: self.try_to_finish}

    async def reported(self, session: AsyncSession, event: events_pb2.DomainEvent) -> None:
        """Note a service's report. Only the latest of each service counts."""
        report = event.account_data_erased
        try:
            event_id, account_id = uuid.UUID(report.deletion_event_id), uuid.UUID(report.account_id)
        except ValueError:
            event_id = account_id = uuid.UUID(int=0)
        deletion = await session.get(Deletion, event_id, with_for_update=True)
        if deletion is None or deletion.account_id != account_id or not report.outcome:
            log.error("a report by %s belongs to no deletion", event.producer)
            return
        if report.outcome == events_pb2.ERASURE_OUTCOME_PSEUDONYMIZED and event.producer != "expense-svc":
            log.error("%s may not keep pseudonymous records", event.producer)
            return
        known = await session.get(ErasureReport, (event_id, event.producer))
        if event.producer == GROUP and known is not None:
            return  # its first report is the moment from which the others are measured
        outcome = events_pb2.ErasureOutcome.Name(report.outcome).removeprefix("ERASURE_OUTCOME_")
        erased = report.erase_time.ToDatetime(tzinfo=dt.timezone.utc)
        values = {"outcome": outcome, "erase_time": erased}
        await session.execute(insert(ErasureReport).values(event_id=event_id, service=event.producer, **values)
                              .on_conflict_do_update(index_elements=["event_id", "service"], set_=values,
                                                     where=ErasureReport.erase_time < erased))
        if event.producer == GROUP:
            # Until now the person could still be a member there, and somebody could have added them to an expense or an
            # event. From now on nobody can. So the others look once more, and only what they report then counts.
            await messaging.republish(session, str(event_id))
        if not await self.missing(session, deletion):
            # A job, because an event's handler must not wait for the identity provider.
            await jobs.schedule(session, FINISH, str(event_id), dt.datetime.now(dt.timezone.utc), {"event_id": str(event_id)})

    async def try_to_finish(self, session: AsyncSession, job: Job) -> None:
        deletion = await session.get(Deletion, uuid.UUID(job.payload["event_id"]), with_for_update=True)
        if deletion is not None:
            await self.finish(session, deletion)

    async def follow_up(self, session: AsyncSession, job: Job) -> None:
        """Once a day until everything is erased."""
        event_id, number = job.payload["event_id"], job.payload["round"] + 1
        deletion = await session.get(Deletion, uuid.UUID(event_id), with_for_update=True)
        if deletion is None or await self.finish(session, deletion):
            return
        now = (await session.execute(select(func.now()))).scalar_one()
        missing = await self.missing(session, deletion)
        if missing:
            await messaging.republish(session, event_id)
        late = deletion.erase_due_time - now <= ALERT_BEFORE
        log.log(logging.ERROR if late else logging.WARNING, "deletion %s, due %s, still waits for: %s", event_id,
                f"{deletion.erase_due_time:%Y-%m-%d}", ", ".join(missing) or "the sign-in, which an operator has to delete")
        await jobs.schedule(session, FOLLOW_UP, _key(event_id, number), now + REPEAT_AFTER,
                            {"event_id": event_id, "round": number})

    async def missing(self, session: AsyncSession, deletion: Deletion) -> list[str]:
        """The services whose report still counts for nothing."""
        reports: dict[str, dt.datetime] = {service: time for service, time in (await session.execute(
            select(ErasureReport.service, ErasureReport.erase_time).where(ErasureReport.event_id == deletion.event_id))).all()}
        group = reports.get(GROUP)
        if group is None:
            return sorted(SERVICES)
        return sorted(s for s in SERVICES if s not in reports or reports[s] < group)

    async def finish(self, session: AsyncSession, deletion: Deletion) -> bool:
        """Close the deletion if nothing is left to do. The sign-in goes last."""
        if deletion.complete_time is not None:
            return True
        if await self.missing(session, deletion):
            return False
        account = await session.get_one(Account, deletion.account_id, with_for_update=True)
        if account.subject is not None and not await self._sign_ins.delete(account.subject):
            return False
        account.subject, deletion.complete_time = None, func.now()  # the ID of a sign-in that is gone has no further use
        await session.flush()
        return True
