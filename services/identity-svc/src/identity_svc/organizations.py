"""Organizations, roles and scoped membership (CU-022).

Every change of a role or membership first locks the organization's row. Two
administrators who try to leave at the same moment therefore go one after the
other, and the second one sees that nobody else is left.
"""
from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.common.v1 import audit_pb2, events_pb2
from circleup.identity.v1 import identity_pb2 as pb
from circleup_grpc import FailedPrecondition, InvalidArgument, NotFound, PermissionDenied

from . import rules, store
from .models import Account, Membership, Organization, messaging

_MEMBER_COUNT = (select(func.count()).select_from(Membership).where(Membership.organization_id == Organization.id)
                 .correlate(Organization).scalar_subquery())


def _message(organization: Organization, members: int) -> pb.Organization:
    message = pb.Organization(organization_id=str(organization.id), name=organization.name, region=organization.region,
                              member_count=members)
    message.create_time.FromDatetime(organization.create_time)
    return message


async def role_in(session: AsyncSession, organization_id: uuid.UUID, account_id: uuid.UUID) -> str | None:
    return await session.scalar(select(Membership.role).where(
        Membership.organization_id == organization_id, Membership.account_id == account_id))


async def open_organization(session: AsyncSession, text: str, *, admin: bool, platform: bool = True,
                            lock: bool = False) -> tuple[Organization, Account, str | None]:
    """The organization, the caller and the caller's role in it.

    Someone outside cannot tell an organization they may not see from one that does not exist.
    """
    key = rules.identifier(text)
    organization = await session.get(Organization, key, with_for_update=lock) if key else None
    account = await store.caller(session)
    role = await role_in(session, organization.id, account.id) if organization else None
    if organization is None or (role is None and not account.platform_admin):
        raise NotFound("Organization not found")
    if admin and role != "ADMIN" and not (platform and account.platform_admin):
        raise PermissionDenied("Only administrators of this organization can do this")
    return organization, account, role


async def keep_an_administrator(session: AsyncSession, organization_id: uuid.UUID, leaving: uuid.UUID) -> None:
    """Refuse if no other administrator with an active account would remain. The organization must be locked."""
    others = await session.scalar(select(func.count()).select_from(Membership).join(Account).where(
        Membership.organization_id == organization_id, Membership.role == "ADMIN", Membership.account_id != leaving,
        Account.status == "ACTIVE"))
    if not others:
        raise FailedPrecondition("Appoint another administrator first", reason="LAST_ORGANIZATION_ADMIN")


async def audit(session: AsyncSession, operation: audit_pb2.AuditOperation, actor: Account, target: uuid.UUID, reason: str,
                organizations: list[str]) -> None:
    await messaging.publish(session, events_pb2.AuditRecorded(
        operation=operation, actor_account_id=str(actor.id), target_id=str(target), reason=reason,
        organization_ids=organizations))


async def create_organization(self, request: pb.CreateOrganizationRequest, context) -> pb.CreateOrganizationResponse:
    name, region = rules.label(request.name, "name"), rules.region(request.region)
    async with self.runtime.sessions.begin() as session:
        await store.platform_administrator(session)
        organization = Organization(name=name, region=region, create_time=self.runtime.now())
        session.add(organization)
        await session.flush()
        return pb.CreateOrganizationResponse(organization=_message(organization, 0))


async def list_organizations(self, request: pb.ListOrganizationsRequest, context) -> pb.ListOrganizationsResponse:
    async with self.runtime.sessions() as session:
        account = await store.caller(session)
        query: Any = select(Organization, _MEMBER_COUNT)
        if not account.platform_admin:
            query = query.join(Membership).where(Membership.account_id == account.id)
        rows, following = await store.page(session, query, Organization.create_time, Organization.id,
                                           request.page_size, request.page_token)
        return pb.ListOrganizationsResponse(organizations=[_message(r[0], r[1]) for r in rows], next_page_token=following)


async def _with_count(session: AsyncSession, organization: Organization) -> pb.Organization:
    count = await session.scalar(select(func.count()).select_from(Membership).where(
        Membership.organization_id == organization.id))
    return _message(organization, count or 0)


async def get_organization(self, request: pb.GetOrganizationRequest, context) -> pb.GetOrganizationResponse:
    async with self.runtime.sessions() as session:
        organization, _, _ = await open_organization(session, request.organization_id, admin=False)
        return pb.GetOrganizationResponse(organization=await _with_count(session, organization))


async def update_organization(self, request: pb.UpdateOrganizationRequest, context) -> pb.UpdateOrganizationResponse:
    async with self.runtime.sessions.begin() as session:
        organization, _, _ = await open_organization(session, request.organization_id, admin=True, lock=True)
        if request.HasField("name"):
            organization.name = rules.label(request.name, "name")
        return pb.UpdateOrganizationResponse(organization=await _with_count(session, organization))


def _member(membership: Membership, account: Account) -> pb.OrganizationMember:
    message = pb.OrganizationMember(profile=store.profile(account), role=store.ROLE[membership.role])
    message.join_time.FromDatetime(membership.join_time)
    return message


async def list_organization_members(self, request: pb.ListOrganizationMembersRequest,
                                    context) -> pb.ListOrganizationMembersResponse:
    async with self.runtime.sessions() as session:
        organization, _, _ = await open_organization(session, request.organization_id, admin=True)
        query: Any = select(Membership, Account).join(Account).where(
            Membership.organization_id == organization.id, Account.status != "DELETED")
        rows, following = await store.page(session, query, Membership.join_time, Membership.account_id,
                                           request.page_size, request.page_token)
        return pb.ListOrganizationMembersResponse(members=[_member(r[0], r[1]) for r in rows], next_page_token=following)


async def _target(session: AsyncSession, organization: Organization, text: str) -> tuple[Membership, Account]:
    key = rules.identifier(text)
    row = (await session.execute(select(Membership, Account).join(Account).where(
        Membership.organization_id == organization.id, Membership.account_id == key))).first() if key else None
    if row is None:
        raise NotFound("This organization has no such member")
    return row[0], row[1]


async def set_organization_member_role(self, request: pb.SetOrganizationMemberRoleRequest,
                                       context) -> pb.SetOrganizationMemberRoleResponse:
    role = store.name_of(store.ROLE, request.role, "role")
    async with self.runtime.sessions.begin() as session:
        organization, actor, own_role = await open_organization(session, request.organization_id, admin=True, lock=True)
        reason = ""
        if own_role != "ADMIN":  # a platform administrator from outside, who only restores an administrator
            if role != "ADMIN":
                raise PermissionDenied("A platform administrator can only appoint an administrator")
            reason = rules.label(request.reason, "reason", 500)
        membership, account = await _target(session, organization, request.account_id)
        if membership.role != role:
            if role == "ADMIN":
                if account.status != "ACTIVE":
                    raise FailedPrecondition("An administrator needs an active account", reason="ACCOUNT_NOT_ACTIVE")
                if own_role != "ADMIN":
                    await audit(session, audit_pb2.AUDIT_OPERATION_ORGANIZATION_ADMIN_APPOINTED, actor, account.id, reason,
                                [str(organization.id)])
            else:
                await keep_an_administrator(session, organization.id, account.id)
            membership.role = role
        return pb.SetOrganizationMemberRoleResponse(member=_member(membership, account))


async def _end(session: AsyncSession, organization: Organization, actor: Account, membership: Membership) -> None:
    if membership.role == "ADMIN":
        await keep_an_administrator(session, organization.id, membership.account_id)
    await session.delete(membership)
    await audit(session, audit_pb2.AUDIT_OPERATION_ORGANIZATION_MEMBER_REMOVED, actor, membership.account_id, "",
                [str(organization.id)])


async def remove_organization_member(self, request: pb.RemoveOrganizationMemberRequest,
                                     context) -> pb.RemoveOrganizationMemberResponse:
    async with self.runtime.sessions.begin() as session:
        organization, actor, _ = await open_organization(session, request.organization_id, admin=True, platform=False, lock=True)
        membership, _ = await _target(session, organization, request.account_id)
        await _end(session, organization, actor, membership)
    return pb.RemoveOrganizationMemberResponse()


async def leave_organization(self, request: pb.LeaveOrganizationRequest, context) -> pb.LeaveOrganizationResponse:
    async with self.runtime.sessions.begin() as session:
        organization, actor, role = await open_organization(session, request.organization_id, admin=False, lock=True)
        if role is None:
            raise InvalidArgument("You are not a member of this organization", reason="NOT_A_MEMBER")
        membership, _ = await _target(session, organization, str(actor.id))
        await _end(session, organization, actor, membership)
    return pb.LeaveOrganizationResponse()
