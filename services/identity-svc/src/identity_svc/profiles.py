"""A person's own account, names of others, and account administration (CU-028)."""
from __future__ import annotations

import re
import uuid
from typing import Any

from sqlalchemy import or_, select

from circleup.common.v1 import audit_pb2
from circleup.identity.v1 import identity_pb2 as pb
from circleup_grpc import FailedPrecondition, InvalidArgument, NotFound, PermissionDenied

from . import rules, store
from .models import Account, Contact, Membership
from .organizations import audit
from .revocations import revoke_everywhere

MAX_PROFILES = 100
_HTTPS_URL = re.compile(r"https://[a-z0-9.-]+(:[0-9]{1,5})?/[A-Za-z0-9._~:/?#\[\]@!$&'()*+,;=%-]*", re.IGNORECASE)


async def get_my_account(self, request: pb.GetMyAccountRequest, context) -> pb.GetMyAccountResponse:
    async with self.runtime.sessions() as session:
        account = await store.caller(session)
        return pb.GetMyAccountResponse(account=(await store.account_messages(session, [account]))[0])


async def update_my_profile(self, request: pb.UpdateMyProfileRequest, context) -> pb.UpdateMyProfileResponse:
    async with self.runtime.sessions.begin() as session:
        account = await store.caller(session, lock=True)
        if request.HasField("display_name"):
            account.display_name = rules.label(request.display_name, "display name")
        if request.HasField("avatar_url"):
            if request.avatar_url and (len(request.avatar_url) > 2048 or not _HTTPS_URL.fullmatch(request.avatar_url)):
                raise InvalidArgument("The avatar must be an https address")
            account.avatar_url = request.avatar_url
        return pb.UpdateMyProfileResponse(account=(await store.account_messages(session, [account]))[0])


async def revoke_my_sessions(self, request: pb.RevokeMySessionsRequest, context) -> pb.RevokeMySessionsResponse:
    async with self.runtime.sessions.begin() as session:
        (await store.caller(session, lock=True)).sessions_valid_after = self.runtime.now()
    return pb.RevokeMySessionsResponse()


async def batch_get_profiles(self, request: pb.BatchGetProfilesRequest, context) -> pb.BatchGetProfilesResponse:
    """Only Group knows who shares a group. IDs it does not name are left out without a word."""
    if len(request.account_ids) > MAX_PROFILES:
        raise InvalidArgument(f"At most {MAX_PROFILES} profiles can be asked for at once")
    wanted = {k for k in map(rules.identifier, request.account_ids) if k}
    async with self.runtime.sessions() as session:
        own = (await store.caller(session)).id
    others = sorted(str(k) for k in wanted if k != own)
    visible = await self.runtime.group.visible_profiles(str(own), others) if others else set()
    # Never more than was asked for, whatever Group answers.
    allowed = {k for k in wanted if k == own or str(k) in visible}
    async with self.runtime.sessions() as session:
        accounts = await session.scalars(
            select(Account).where(Account.id.in_(allowed), Account.status != "DELETED").order_by(Account.id))
        return pb.BatchGetProfilesResponse(profiles=[store.profile(a) for a in accounts])


async def _scope(session, account: Account) -> list[uuid.UUID] | None:
    """Organizations the caller administers. None means all: a platform administrator."""
    if account.platform_admin:
        return None
    found = list(await session.scalars(select(Membership.organization_id).where(
        Membership.account_id == account.id, Membership.role == "ADMIN")))
    if not found:
        raise PermissionDenied("Only administrators can do this")
    return found


async def _limited(session, accounts: list[Account], scope: list[uuid.UUID] | None) -> list[pb.Account]:
    """What the caller may see. An organization administrator sees no contacts and no other memberships."""
    messages = await store.account_messages(session, accounts)
    if scope is not None:
        inside = {str(k) for k in scope}
        for message in messages:
            organizations = [o for o in message.organizations if o.organization_id in inside]
            del message.contacts[:], message.organizations[:]
            message.organizations.extend(organizations)
            message.platform_role = pb.PLATFORM_ROLE_UNSPECIFIED
    return messages


async def admin_list_accounts(self, request: pb.AdminListAccountsRequest, context) -> pb.AdminListAccountsResponse:
    async with self.runtime.sessions() as session:
        scope = await _scope(session, await store.caller(session))
        query: Any = select(Account)
        organizations = scope
        if request.organization_id:
            key = rules.identifier(request.organization_id)
            if key is None or (scope is not None and key not in scope):
                raise NotFound("Organization not found")
            organizations = [key]
        if organizations is not None:
            members = select(Membership.account_id).where(Membership.organization_id.in_(organizations))
            query = query.where(Account.id.in_(members))
        if request.status:
            query = query.where(Account.status == store.name_of(store.STATUS, request.status, "status"))
        if request.query:
            text = rules.label(request.query, "query")
            matches = [Account.display_name.icontains(text, autoescape=True)]
            if scope is None:  # contacts are outside an organization administrator's scope, so searching them is too
                matches.append(Account.id.in_(select(Contact.account_id).where(
                    Contact.address == text.lower(), Contact.verified_time.is_not(None))))
            query = query.where(or_(*matches))
        rows, following = await store.page(session, query, Account.create_time, Account.id, request.page_size, request.page_token)
        accounts = await _limited(session, [r[0] for r in rows], scope)
        return pb.AdminListAccountsResponse(accounts=accounts, next_page_token=following)


async def admin_get_account(self, request: pb.AdminGetAccountRequest, context) -> pb.AdminGetAccountResponse:
    async with self.runtime.sessions() as session:
        scope = await _scope(session, await store.caller(session))
        account = await store.find_account(session, request.account_id)
        if scope is not None and await session.scalar(select(Membership.account_id).where(
                Membership.account_id == account.id, Membership.organization_id.in_(scope)).limit(1)) is None:
            raise NotFound("Account not found")
        return pb.AdminGetAccountResponse(account=(await _limited(session, [account], scope))[0])


async def _set_status(self, account_id: str, reason: str, status: str, operation: audit_pb2.AuditOperation) -> pb.Account:
    async with self.runtime.sessions.begin() as session:
        actor = await store.platform_administrator(session)
        reason = rules.label(reason, "reason", 500)
        account = await store.find_account(session, account_id, lock=True)
        if account.id == actor.id:
            raise InvalidArgument("You cannot change the status of your own account")
        if account.status == "DELETED":
            raise FailedPrecondition("This account was deleted", reason="ACCOUNT_NOT_ACTIVE")
        message = (await store.account_messages(session, [account]))[0]
        if account.status != status:
            account.status = status
            message.status = store.STATUS[status]
            if status == "SUSPENDED":
                await revoke_everywhere(session, account.id, "ACCOUNT_SUSPENDED")
            await audit(session, operation, actor, account.id, reason, [o.organization_id for o in message.organizations])
    return message


async def suspend_account(self, request: pb.SuspendAccountRequest, context) -> pb.SuspendAccountResponse:
    return pb.SuspendAccountResponse(account=await _set_status(
        self, request.account_id, request.reason, "SUSPENDED", audit_pb2.AUDIT_OPERATION_ACCOUNT_SUSPENDED))


async def reinstate_account(self, request: pb.ReinstateAccountRequest, context) -> pb.ReinstateAccountResponse:
    return pb.ReinstateAccountResponse(account=await _set_status(
        self, request.account_id, request.reason, "ACTIVE", audit_pb2.AUDIT_OPERATION_ACCOUNT_REINSTATED))
