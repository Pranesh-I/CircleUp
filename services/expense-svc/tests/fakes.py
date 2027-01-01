"""Fakes of the Group and Identity contracts, served over real mTLS. Group's fake uses the real role table."""
from __future__ import annotations

from dataclasses import dataclass, field

from circleup.group.v1 import group_pb2 as g
from circleup.group.v1 import group_pb2_grpc
from circleup.identity.v1 import identity_pb2 as i
from circleup.identity.v1 import identity_pb2_grpc
from circleup.notification.v1 import notification_pb2 as n
from circleup.notification.v1 import notification_pb2_grpc
from circleup_grpc import Unavailable
from group_svc import policy
from group_svc.policy import Relation


@dataclass
class FakeGroup:
    owner: str
    members: list[str]
    former: list[str] = field(default_factory=list)
    status: int = g.GROUP_STATUS_ACTIVE
    expenses_enabled: bool = True

    def leave(self, account_id: str) -> None:
        self.members.remove(account_id)
        self.former.append(account_id)

    def close(self) -> None:
        self.former += self.members
        self.members, self.status = [], g.GROUP_STATUS_CLOSED


class FakeGroupService(group_pb2_grpc.GroupServiceServicer):
    def __init__(self) -> None:
        self.groups: dict[str, FakeGroup] = {}
        self.down = False

    async def Authorize(self, request, context):
        if self.down:
            raise Unavailable("down")
        group = self.groups.get(request.group_id)
        if group is None:
            return g.AuthorizeResponse(denial_reason="NOT_A_MEMBER")
        account = request.account_id
        relation = (Relation.OWNER if account == group.owner and account in group.members else
                    Relation.MEMBER if account in group.members else
                    Relation.FORMER if account in group.former else Relation.NONE)
        rules = g.RuleSet(expenses_enabled=group.expenses_enabled)
        reason = policy.denial(request.action, relation, group.status, len(group.members), rules)
        return g.AuthorizeResponse(
            allowed=not reason, denial_reason=reason, role=relation.role, group_status=group.status, rules=rules,
            member_account_ids=group.members if not reason and relation.current else [])


class FakeIdentityService(identity_pb2_grpc.IdentityServiceServicer):
    def __init__(self) -> None:
        self.down = False
        #: Every account that somebody asked a name for.
        self.asked: set[str] = set()

    async def GetProfilesForService(self, request, context):
        if self.down:
            raise Unavailable("down")
        self.asked.update(request.account_ids)
        return i.GetProfilesForServiceResponse(
            profiles=[i.Profile(account_id=a, display_name=name_of(a)) for a in request.account_ids])


class FakeNotificationService(notification_pb2_grpc.NotificationServiceServicer):
    """Accepts each occasion once, as the real one does."""

    def __init__(self) -> None:
        self.down = False
        self.accepted: dict[str, n.SendNotificationRequest] = {}

    async def SendNotification(self, request, context):
        if self.down:
            raise Unavailable("down")
        self.accepted.setdefault(request.deduplication_id, request)
        return n.SendNotificationResponse(accepted_count=1)

    def to(self, account_id: str) -> list[n.SendNotificationRequest]:
        return [r for r in self.accepted.values() if account_id in r.account_ids]


def name_of(account_id: str) -> str:
    return f"Name {account_id[:8]}"
