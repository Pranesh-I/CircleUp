"""Organization invitations (CU-022) and what registration needs from them (CU-027)."""
from __future__ import annotations

import datetime as dt
import secrets
import uuid
from typing import Any

from sqlalchemy import and_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.identity.v1 import identity_pb2 as pb
from circleup.notification.v1 import notification_pb2
from circleup_grpc import FailedPrecondition, InvalidArgument, NotFound, PermissionDenied

from . import rules, store
from .models import Contact, Invitation, Membership, Organization
from .organizations import open_organization, role_in

_STATUS: dict[str, Any] = {n: pb.OrganizationInvitationStatus.Value(f"ORGANIZATION_INVITATION_STATUS_{n}")
           for n in ("PENDING", "ACCEPTED", "DECLINED", "REVOKED", "EXPIRED")}


def _invalid() -> NotFound:
    return NotFound("This invitation is not valid", reason="INVITATION_INVALID")


def _message(invitation: Invitation, organization: Organization, now: dt.datetime) -> pb.OrganizationInvitation:
    expired = invitation.status == "PENDING" and invitation.expire_time <= now
    message = pb.OrganizationInvitation(
        invitation_id=str(invitation.id), organization_id=str(organization.id), organization_name=organization.name,
        status=_STATUS["EXPIRED" if expired else invitation.status],
        address_hint=rules.masked(invitation.kind, invitation.address))
    message.expire_time.FromDatetime(invitation.expire_time)
    return message


async def issue(session: AsyncSession, organization: Organization, kind: str, address: str, now: dt.datetime,
                lifetime: dt.timedelta, inviter: uuid.UUID | None) -> tuple[Invitation, str]:
    """Store an invitation and return it with its token. An earlier pending one for the address stops working."""
    await session.execute(update(Invitation).where(
        Invitation.organization_id == organization.id, Invitation.kind == kind, Invitation.address == address,
        Invitation.status == "PENDING").values(status="REVOKED"))
    token = secrets.token_urlsafe(32)
    invitation = Invitation(organization_id=organization.id, kind=kind, address=address, token_hash=rules.digest(token),
                            inviter_account_id=inviter, expire_time=now + lifetime, create_time=now)
    session.add(invitation)
    await session.flush()
    return invitation, token


async def create_organization_invitation(self, request: pb.CreateOrganizationInvitationRequest,
                                         context) -> pb.CreateOrganizationInvitationResponse:
    rt = self.runtime
    kind = store.name_of(store.KIND, request.kind, "contact kind")
    address = rules.address(kind, request.address)
    async with rt.sessions.begin() as session:
        organization, account, _ = await open_organization(session, request.organization_id, admin=True, lock=True)
        invitation, token = await issue(session, organization, kind, address, rt.now(), rt.settings.invitation_lifetime,
                                        account.id)
        # Sent before the commit: an invitation that could not be sent must not exist.
        await rt.messages.send(
            notification_pb2.NOTIFICATION_KIND_ORGANIZATION_INVITATION, kind, address, f"organization-invitation:{invitation.id}",
            {"token": token, "organization_name": organization.name}, invitation.expire_time)
        reply = pb.CreateOrganizationInvitationResponse(invitation_id=str(invitation.id))
        reply.expire_time.FromDatetime(invitation.expire_time)
    return reply


async def list_organization_invitations(self, request: pb.ListOrganizationInvitationsRequest,
                                        context) -> pb.ListOrganizationInvitationsResponse:
    now = self.runtime.now()
    async with self.runtime.sessions() as session:
        organization, _, _ = await open_organization(session, request.organization_id, admin=True, platform=False)
        query: Any = select(Invitation).where(Invitation.organization_id == organization.id)
        if request.status:
            status = store.name_of(_STATUS, request.status, "status")
            if status == "EXPIRED":
                query = query.where(Invitation.status == "PENDING", Invitation.expire_time <= now)
            else:
                query = query.where(Invitation.status == status)
                if status == "PENDING":
                    query = query.where(Invitation.expire_time > now)
        rows, following = await store.page(session, query, Invitation.create_time, Invitation.id,
                                           request.page_size, request.page_token)
        return pb.ListOrganizationInvitationsResponse(
            invitations=[_message(r[0], organization, now) for r in rows], next_page_token=following)


async def revoke_organization_invitation(self, request: pb.RevokeOrganizationInvitationRequest,
                                         context) -> pb.RevokeOrganizationInvitationResponse:
    async with self.runtime.sessions.begin() as session:
        organization, _, _ = await open_organization(session, request.organization_id, admin=True, platform=False)
        invitation = await _by_id(session, request.invitation_id, lock=True)
        if invitation is None or invitation.organization_id != organization.id:
            raise NotFound("Invitation not found")
        if invitation.status not in ("PENDING", "REVOKED"):
            raise FailedPrecondition("This invitation was already answered", reason="INVITATION_INVALID")
        invitation.status = "REVOKED"
    return pb.RevokeOrganizationInvitationResponse()


async def list_my_organization_invitations(self, request: pb.ListMyOrganizationInvitationsRequest,
                                           context) -> pb.ListMyOrganizationInvitationsResponse:
    now = self.runtime.now()
    async with self.runtime.sessions() as session:
        account = await store.caller(session)
        query: Any = (
            select(Invitation, Organization).join(Organization)
            .join(Contact, and_(Contact.kind == Invitation.kind, Contact.address == Invitation.address))
            .where(Contact.account_id == account.id, Contact.verified_time.is_not(None),
                   Invitation.status == "PENDING", Invitation.expire_time > now))
        rows, following = await store.page(session, query, Invitation.create_time, Invitation.id,
                                           request.page_size, request.page_token)
        return pb.ListMyOrganizationInvitationsResponse(
            invitations=[_message(r[0], r[1], now) for r in rows], next_page_token=following)


async def _by_id(session: AsyncSession, text: str, *, lock: bool = False) -> Invitation | None:
    key = rules.identifier(text)
    return await session.get(Invitation, key, with_for_update=lock, populate_existing=True) if key else None


async def by_token(session: AsyncSession, token: str, *, lock: bool = False) -> Invitation | None:
    query = select(Invitation).where(Invitation.token_hash == rules.digest(token)).execution_options(populate_existing=True)
    return await session.scalar(query.with_for_update() if lock else query) if token else None


def usable(invitation: Invitation | None, now: dt.datetime) -> Invitation:
    if invitation is None or invitation.status != "PENDING":
        raise _invalid()
    if invitation.expire_time <= now:
        raise FailedPrecondition("This invitation has expired", reason="INVITATION_EXPIRED")
    return invitation


async def join(session: AsyncSession, invitation: Invitation, account_id: uuid.UUID, now: dt.datetime) -> None:
    """Use up a locked invitation. Someone who is already a member keeps their role."""
    await session.execute(insert(Membership).values(
        organization_id=invitation.organization_id, account_id=account_id, role="MEMBER", join_time=now).on_conflict_do_nothing())
    invitation.status, invitation.accepted_by = "ACCEPTED", account_id


async def _mine(session: AsyncSession, request: Any, account_id: uuid.UUID, *, lock: bool) -> Invitation:
    """The named invitation, if its address is a verified contact of the account. A forwarded link is not enough."""
    credential = request.WhichOneof("credential")
    if credential is None:
        raise InvalidArgument("An invitation is required")
    invitation = (await _by_id(session, request.invitation_id, lock=lock) if credential == "invitation_id"
                  else await by_token(session, request.token, lock=lock))
    if invitation is None:
        raise _invalid()
    owned = await session.scalar(select(Contact.id).where(
        Contact.account_id == account_id, Contact.kind == invitation.kind, Contact.address == invitation.address,
        Contact.verified_time.is_not(None)))
    if owned is None:
        if credential == "token":
            raise PermissionDenied("This invitation was sent to an address that is not verified on your account",
                                   reason="CONTACT_NOT_VERIFIED")
        raise _invalid()
    return invitation


async def accept_organization_invitation(self, request: pb.AcceptOrganizationInvitationRequest,
                                         context) -> pb.AcceptOrganizationInvitationResponse:
    from .registration import check_age  # registration also uses this module

    rt = self.runtime

    async def repeated(session: AsyncSession, invitation: Invitation, account_id: uuid.UUID) -> str | None:
        if invitation.status == "ACCEPTED" and invitation.accepted_by == account_id:
            return await role_in(session, invitation.organization_id, account_id)
        return None

    async with rt.sessions() as session:
        account = await store.caller(session)
        invitation = await _mine(session, request, account.id, lock=False)
        organization = await session.get_one(Organization, invitation.organization_id)
        role = await repeated(session, invitation, account.id)
        if role is None:
            usable(invitation, rt.now())
    if role is None:
        # Asks Group, so no transaction is open meanwhile.
        await check_age(rt, account.date_of_birth, organization)
        async with rt.sessions.begin() as session:
            account = await store.caller(session)
            invitation = await _mine(session, request, account.id, lock=True)
            role = await repeated(session, invitation, account.id)
            if role is None:
                await join(session, usable(invitation, rt.now()), account.id, rt.now())
                role = await role_in(session, invitation.organization_id, account.id)
    return pb.AcceptOrganizationInvitationResponse(membership=pb.OrganizationMembership(
        organization_id=str(organization.id), role=store.ROLE[role or "MEMBER"], region=organization.region))


async def decline_organization_invitation(self, request: pb.DeclineOrganizationInvitationRequest,
                                          context) -> pb.DeclineOrganizationInvitationResponse:
    async with self.runtime.sessions.begin() as session:
        account = await store.caller(session)
        invitation = await _mine(session, request, account.id, lock=True)
        if invitation.status != "DECLINED":
            usable(invitation, self.runtime.now()).status = "DECLINED"
    return pb.DeclineOrganizationInvitationResponse()
