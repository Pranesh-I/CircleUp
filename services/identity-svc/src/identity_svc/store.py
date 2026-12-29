"""Queries and messages that several handlers share. Always reads committed data, never a cache."""
from __future__ import annotations

import uuid
from collections import defaultdict
from collections.abc import Iterable, Sequence
from typing import Any

from sqlalchemy import ARRAY, Select, any_, literal, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.identity.v1 import identity_pb2 as pb
from circleup_grpc import InvalidArgument, NotFound, PermissionDenied, current_actor

from . import rules
from .models import Account, Contact, Membership, Organization

STATUS: dict[str, Any] = {n: pb.AccountStatus.Value(f"ACCOUNT_STATUS_{n}") for n in ("ACTIVE", "SUSPENDED", "DELETED")}
ROLE: dict[str, Any] = {n: pb.OrganizationRole.Value(f"ORGANIZATION_ROLE_{n}") for n in ("MEMBER", "ADMIN")}
KIND: dict[str, Any] = {n: pb.ContactKind.Value(f"CONTACT_KIND_{n}") for n in ("EMAIL", "PHONE")}


def name_of(values: dict[str, Any], value: int, what: str) -> str:
    for name, number in values.items():
        if number == value:
            return name
    raise InvalidArgument(f"The {what} is missing or unknown")


def platform_role(account: Account) -> pb.PlatformRole:
    return pb.PLATFORM_ROLE_ADMIN if account.platform_admin else pb.PLATFORM_ROLE_NONE


async def caller(session: AsyncSession, *, lock: bool = False) -> Account:
    """The acting account, read again: it may have been suspended since the principal was signed."""
    key = rules.identifier(current_actor().account_id)
    account = await session.get(Account, key, with_for_update=lock) if key else None
    if account is None or account.status != "ACTIVE":
        raise PermissionDenied("This account is not active", reason="ACCOUNT_NOT_ACTIVE")
    return account


async def platform_administrator(session: AsyncSession) -> Account:
    account = await caller(session)
    if not account.platform_admin:
        raise PermissionDenied("Only platform administrators can do this")
    return account


def among(column: Any, values: Iterable[Any]) -> Any:
    """``column = ANY(array)``. One parameter for any number of values: the driver parses each ``IN`` parameter."""
    return column == any_(literal(list(values), ARRAY(column.type)))


async def memberships(session: AsyncSession, accounts: Iterable[uuid.UUID]) -> dict[uuid.UUID, list[pb.OrganizationMembership]]:
    found: dict[uuid.UUID, list[pb.OrganizationMembership]] = defaultdict(list)
    query = (select(Membership.account_id, Membership.organization_id, Membership.role, Organization.region)
             .join(Organization).where(among(Membership.account_id, accounts))
             .order_by(Membership.join_time, Membership.organization_id))
    for account_id, organization_id, role, region in await session.execute(query):
        found[account_id].append(pb.OrganizationMembership(organization_id=str(organization_id), role=ROLE[role], region=region))
    return found


async def account_messages(session: AsyncSession, accounts: Sequence[Account]) -> list[pb.Account]:
    """Full accounts, for the person themselves and for platform administrators."""
    keys = [a.id for a in accounts]
    organizations = await memberships(session, keys)
    contacts: dict[uuid.UUID, list[pb.Contact]] = defaultdict(list)
    query = select(Contact).where(Contact.account_id.in_(keys)).order_by(Contact.create_time, Contact.id)
    for contact in await session.scalars(query):
        contacts[contact.account_id].append(contact_message(contact))
    result = []
    for account in accounts:
        message = pb.Account(account_id=str(account.id), display_name=account.display_name, avatar_url=account.avatar_url,
                             status=STATUS[account.status], platform_role=platform_role(account),
                             age_assurance=pb.AGE_ASSURANCE_SELF_DECLARED, contacts=contacts[account.id],
                             organizations=organizations[account.id])
        message.create_time.FromDatetime(account.create_time)
        result.append(message)
    return result


def contact_message(contact: Contact) -> pb.Contact:
    return pb.Contact(contact_id=str(contact.id), kind=KIND[contact.kind], address=contact.address,
                      verified=contact.verified_time is not None)


def profile(account: Account, *, avatar: bool = True) -> pb.Profile:
    return pb.Profile(account_id=str(account.id), display_name=account.display_name,
                      avatar_url=account.avatar_url if avatar else "")


async def find_account(session: AsyncSession, text: str, *, lock: bool = False) -> Account:
    key = rules.identifier(text)
    account = await session.get(Account, key, with_for_update=lock) if key else None
    if account is None:
        raise NotFound("Account not found")
    return account


async def page(session: AsyncSession, query: Select[Any], time: Any, key: Any, size: int, token: str) -> tuple[list[Any], str]:
    """One page of rows, oldest first. The last two columns of each row are ``time`` and ``key``."""
    size, start = rules.page_size(size), rules.page_start(token)
    if start:
        query = query.where(tuple_(time, key) > start)
    rows = list(await session.execute(query.add_columns(time, key).order_by(time, key).limit(size + 1)))
    following = rules.page_token(rows[size - 1][-2], rows[size - 1][-1]) if len(rows) > size else ""
    return rows[:size], following
