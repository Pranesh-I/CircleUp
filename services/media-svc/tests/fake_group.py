"""A fake of the Group contract, served over real mTLS. AuthorizeReportedPhoto comes with CU-064."""
from __future__ import annotations

from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field

from circleup.common.v1 import actions_pb2 as a
from circleup.group.v1 import group_pb2 as g
from circleup.group.v1 import group_pb2_grpc
from circleup_grpc import Unavailable


def approved_rules() -> g.RuleSet:
    return g.RuleSet(
        images_enabled=True, accepted_image_types=[g.IMAGE_TYPE_JPEG, g.IMAGE_TYPE_PNG, g.IMAGE_TYPE_WEBP],
        maximum_image_bytes=10_000_000, group_storage_bytes=1_000_000_000)


@dataclass
class FakeGroup:
    owner: str
    members: list[str]
    rules: g.RuleSet = field(default_factory=approved_rules)
    #: False: pending or restricted.
    active: bool = True


@dataclass
class Report:
    administrator: str
    group_id: str
    photo_id: str
    organization_id: str = ""
    open: bool = True


class FakeGroupService(group_pb2_grpc.GroupServiceServicer):
    def __init__(self) -> None:
        self.groups: dict[str, FakeGroup] = {}
        self.reports: dict[str, Report] = {}
        self.down = False
        #: Runs once, after the next answer was decided: something that changes at that moment.
        self.meanwhile: Callable[[], Awaitable[None]] | None = None

    async def Authorize(self, request, context):
        if self.down:
            raise Unavailable("down")
        group = self.groups.get(request.group_id)
        if group is None or request.account_id not in group.members:
            return g.AuthorizeResponse(denial_reason="NOT_A_MEMBER")
        upload = request.action == a.ACTION_PHOTO_UPLOAD
        assert upload or request.action in (a.ACTION_PHOTO_VIEW, a.ACTION_PHOTO_DELETE)
        reason = ""
        if not group.rules.images_enabled and request.action != a.ACTION_PHOTO_DELETE:
            reason = "FEATURE_DISABLED"
        elif upload and not group.active:
            reason = "GROUP_NOT_ACTIVE"
        role = g.MEMBER_ROLE_OWNER if request.account_id == group.owner else g.MEMBER_ROLE_MEMBER
        reply = g.AuthorizeResponse(allowed=not reason, denial_reason=reason, role=role, rules=group.rules)
        if self.meanwhile:
            action, self.meanwhile = self.meanwhile, None
            await action()
        return reply

    async def AuthorizeReportedPhoto(self, request, context):
        if self.down:
            raise Unavailable("down")
        report = self.reports.get(request.report_id)
        if report is None or report.administrator != request.account_id:
            return g.AuthorizeReportedPhotoResponse(denial_reason="PERMISSION_DENIED")
        if not report.open:
            return g.AuthorizeReportedPhotoResponse(denial_reason="REPORT_NOT_OPEN")
        return g.AuthorizeReportedPhotoResponse(
            allowed=True, group_id=report.group_id, photo_id=report.photo_id, organization_id=report.organization_id)
