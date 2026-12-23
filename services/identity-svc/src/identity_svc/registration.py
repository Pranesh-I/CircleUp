"""Creating the account for a verified sign-in, and the age check on the server (CU-027)."""
from __future__ import annotations

import datetime as dt

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError

from circleup.identity.v1 import identity_pb2 as pb
from circleup_grpc import AlreadyExists, FailedPrecondition, PermissionDenied, Unauthenticated
from circleup_grpc.context import actor_var

from . import invitations, rules, store
from .models import Account, Contact, Organization
from .runtime import Runtime


async def check_age(rt: Runtime, born: dt.date | None, organization: Organization) -> None:
    """Global, regional and organization rules together, as Group composes them. Never below 18."""
    if not organization.region:
        raise FailedPrecondition("The organization has no region", reason="REGION_UNKNOWN")
    found = await rt.group.registration_rules(organization.region, str(organization.id))
    minimum = max(rules.GLOBAL_MINIMUM_AGE, found.registration_minimum_age)
    maximum = found.registration_maximum_age if found.HasField("registration_maximum_age") else None
    if not rules.age_allowed(born, rt.now().date(), minimum, maximum):
        raise FailedPrecondition("You do not meet the age rules", reason="AGE_NOT_ELIGIBLE")


async def register_account(self, request: pb.RegisterAccountRequest, context) -> pb.RegisterAccountResponse:
    rt = self.runtime
    actor = actor_var.get()
    if actor is None or not actor.subject:
        raise Unauthenticated("Sign in to register")
    if actor.account_id:
        raise AlreadyExists("This sign-in already has an account")
    name = rules.label(request.display_name, "display name")
    born = rules.birth_date(request.date_of_birth, rt.now().date())
    contacts = rules.provider_contacts(actor.verified_contacts)
    async with rt.sessions() as session:
        invitation = invitations.usable(await invitations.by_token(session, request.organization_invitation_token), rt.now())
        invited = (invitation.kind, invitation.address)
        if invited not in contacts:
            raise PermissionDenied("Sign in with the address that was invited, and verify it", reason="CONTACT_NOT_VERIFIED")
        organization = await session.get_one(Organization, invitation.organization_id)
    await check_age(rt, born, organization)  # asks Group, so no transaction is open meanwhile
    try:
        async with rt.sessions.begin() as session:
            invitation = invitations.usable(
                await invitations.by_token(session, request.organization_invitation_token, lock=True), rt.now())
            account = Account(subject=actor.subject, display_name=name, date_of_birth=born, region=organization.region,
                              create_time=rt.now())
            session.add(account)
            await session.flush()
            session.add(Contact(account_id=account.id, kind=invited[0], address=invited[1], verified_time=rt.now()))
            await session.flush()
            for kind, address in contacts:
                # A second contact that another account already verified is left out.
                await session.execute(insert(Contact).values(
                    account_id=account.id, kind=kind, address=address, verified_time=rt.now()).on_conflict_do_nothing())
            await invitations.join(session, invitation, account.id, rt.now())
            await session.flush()
            account = await session.scalar(select(Account).where(Account.id == account.id)
                                           .execution_options(populate_existing=True)) or account
            message = (await store.account_messages(session, [account]))[0]
    except IntegrityError:
        raise AlreadyExists("This sign-in or address already has an account") from None
    return pb.RegisterAccountResponse(account=message)
