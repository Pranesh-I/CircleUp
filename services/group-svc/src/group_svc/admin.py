"""Who may administer what. Roles come from Identity on every request, never from the client or a cache."""
from __future__ import annotations

import unicodedata
from collections.abc import Mapping
from dataclasses import dataclass

from circleup.identity.v1 import identity_pb2
from circleup_grpc import InvalidArgument, PermissionDenied, current_actor

from . import policy
from .identity import IdentityClient, is_active

REASON_LENGTH = 500


def refused() -> PermissionDenied:
    """The same for a missing role, somebody else's scope and a scope that does not exist."""
    return PermissionDenied("This is outside your administrator scope")


@dataclass(frozen=True)
class Authority:
    account_id: str
    #: Platform administrator.
    platform: bool
    #: Organizations that the account administers, each with its region.
    organizations: Mapping[str, str]


async def authority(identity: IdentityClient) -> Authority:
    """The acting administrator, or a refusal."""
    account_id = current_actor().account_id
    account = await identity.check(account_id)
    if not is_active(account):
        raise policy.denied("ACCOUNT_NOT_ACTIVE")
    found = Authority(
        account_id, account.platform_role == identity_pb2.PLATFORM_ROLE_ADMIN,
        {o.organization_id: o.region for o in account.organizations if o.role == identity_pb2.ORGANIZATION_ROLE_ADMIN})
    if not found.platform and not found.organizations:
        raise refused()
    return found


def clean_reason(text: str, what: str = "reason") -> str:
    """Written to the audit log, so it is required, short and visible as it was entered."""
    text = unicodedata.normalize("NFC", text).strip()
    if not 1 <= len(text) <= REASON_LENGTH or not text.isprintable():
        raise InvalidArgument(f"{what} must be 1 to {REASON_LENGTH} printable characters")
    return text
