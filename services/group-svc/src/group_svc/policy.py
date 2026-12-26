"""Who may do what in a group: the approved role and state table (docs/contract-coverage.md, D1).

Pure functions without I/O. Every decision in this service, and every ``Authorize`` answer, comes from here.
The owning service still checks "own" (for example, a member may delete only their own photo), and uses
the returned group status and role. In particular, EVENT_UPDATE is allowed in a PENDING or RESTRICTED group
because an event may be cancelled there; Event must refuse any other change unless the group is ACTIVE.
"""
from __future__ import annotations

import enum
import uuid

from circleup.common.v1 import actions_pb2 as a
from circleup.group.v1 import group_pb2 as g
from circleup_grpc import FailedPrecondition, PermissionDenied, ServiceError


class Relation(enum.Enum):
    NONE = "none"
    FORMER = "former"
    MEMBER = "member"
    OWNER = "owner"

    @property
    def current(self) -> bool:
        return self in (Relation.MEMBER, Relation.OWNER)

    @property
    def role(self) -> g.MemberRole:
        return {Relation.OWNER: g.MEMBER_ROLE_OWNER, Relation.MEMBER: g.MEMBER_ROLE_MEMBER}.get(self, g.MEMBER_ROLE_UNSPECIFIED)


OWNER_ONLY = frozenset({a.ACTION_GROUP_UPDATE, a.ACTION_GROUP_CLOSE, a.ACTION_MEMBER_INVITE, a.ACTION_MEMBER_REMOVE,
                        a.ACTION_OWNERSHIP_TRANSFER})
#: New ordinary activity. Needs an ACTIVE group and a member within the current age range.
NEW_ACTIVITY = frozenset({a.ACTION_LOCATION_SHARE, a.ACTION_PIN_CREATE, a.ACTION_PHOTO_UPLOAD, a.ACTION_EXPENSE_CREATE,
                          a.ACTION_CALL_START, a.ACTION_CALL_JOIN, a.ACTION_EVENT_CREATE, a.ACTION_EVENT_RSVP,
                          a.ACTION_MESSAGE_SEND})
#: Also needs the age range: positions are live data, not a historical record.
AGE_LIMITED = NEW_ACTIVITY | {a.ACTION_LOCATION_VIEW}
#: One's own debts can always be settled: after leaving, and in a suspended or closed group.
SETTLEMENT = frozenset({a.ACTION_SETTLEMENT_PROPOSE, a.ACTION_SETTLEMENT_DECIDE})
#: The rule that switches each action off. Settling debts, deleting a photo and ending a call always stay possible.
FEATURES: dict[int, str] = {
    a.ACTION_LOCATION_SHARE: "location_enabled", a.ACTION_LOCATION_VIEW: "location_enabled",
    a.ACTION_PIN_CREATE: "location_enabled",
    a.ACTION_PHOTO_UPLOAD: "images_enabled", a.ACTION_PHOTO_VIEW: "images_enabled",
    a.ACTION_EXPENSE_CREATE: "expenses_enabled", a.ACTION_EXPENSE_VIEW: "expenses_enabled",
    a.ACTION_EXPENSE_UPDATE: "expenses_enabled",
    a.ACTION_CALL_START: "calls_enabled", a.ACTION_CALL_JOIN: "calls_enabled", a.ACTION_CALL_VIEW: "calls_enabled",
    a.ACTION_EVENT_CREATE: "events_enabled", a.ACTION_EVENT_VIEW: "events_enabled",
    a.ACTION_EVENT_UPDATE: "events_enabled", a.ACTION_EVENT_RSVP: "events_enabled",
}
KNOWN = OWNER_ONLY | NEW_ACTIVITY | SETTLEMENT | set(FEATURES) | {
    a.ACTION_GROUP_VIEW, a.ACTION_PHOTO_DELETE, a.ACTION_CALL_END}

ENDED = (g.GROUP_STATUS_SUSPENDED, g.GROUP_STATUS_CLOSED)

_DENIALS: dict[str, tuple[type[ServiceError], str]] = {
    "NOT_A_MEMBER": (PermissionDenied, "You are not a member of this group"),
    "PERMISSION_DENIED": (PermissionDenied, "Your role does not allow this"),
    "ACCOUNT_NOT_ACTIVE": (PermissionDenied, "The account is not active"),
    "AGE_NOT_ELIGIBLE": (PermissionDenied, "The age rules do not allow this"),
    "CONTACT_NOT_VERIFIED": (FailedPrecondition, "Verify an email address or phone number first"),
    "GROUP_NOT_ACTIVE": (FailedPrecondition, "The group's current state does not allow this"),
    "GROUP_HAS_MEMBERS": (FailedPrecondition, "The group still has other members"),
    "FEATURE_DISABLED": (FailedPrecondition, "This feature is switched off"),
}


def denied(reason: str) -> ServiceError:
    """The error for a denial reason."""
    kind, message = _DENIALS[reason]
    return kind(message, reason=reason)


def group_status(*, member_count: int, minimum: int, activated: bool, suspended: bool, closed: bool) -> g.GroupStatus:
    """Derived from the current minimum, so a rule change takes effect at once."""
    if closed:
        return g.GROUP_STATUS_CLOSED
    if suspended:
        return g.GROUP_STATUS_SUSPENDED
    if member_count >= minimum:
        return g.GROUP_STATUS_ACTIVE
    return g.GROUP_STATUS_RESTRICTED if activated else g.GROUP_STATUS_PENDING


def denial(action: int, relation: Relation, status: int, member_count: int, rules: g.RuleSet) -> str:
    """Why membership, role, state or rules refuse ``action``. Empty if they do not. An unknown action is refused."""
    if action in SETTLEMENT and relation is not Relation.NONE:
        return ""
    if not relation.current:
        return "NOT_A_MEMBER"
    if status in ENDED:
        return "GROUP_NOT_ACTIVE"
    if action not in KNOWN or (action in OWNER_ONLY and relation is not Relation.OWNER):
        return "PERMISSION_DENIED"
    if action == a.ACTION_GROUP_CLOSE and member_count > 1:
        return "GROUP_HAS_MEMBERS"
    if action in FEATURES and not getattr(rules, FEATURES[action]):
        return "FEATURE_DISABLED"
    if action in NEW_ACTIVITY and status != g.GROUP_STATUS_ACTIVE:
        return "GROUP_NOT_ACTIVE"
    return ""


def account_denial(action: int, *, active: bool, age_eligible: bool) -> str:
    """Why the account's current state refuses ``action``. Empty if it does not."""
    if not active:
        return "ACCOUNT_NOT_ACTIVE"
    return "AGE_NOT_ELIGIBLE" if action in AGE_LIMITED and not age_eligible else ""


def own_colour(group_id: uuid.UUID) -> int:
    """The colour of a group whose owner never chose one: FNV-1a, 32 bits, as in the web and phone apps."""
    value = 0x811C9DC5
    for byte in str(group_id).encode():
        value = (value ^ byte) * 0x01000193 & 0xFFFFFFFF
    return value % 9 + 1
