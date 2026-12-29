"""RPC handlers for reports (CU-063)."""
from __future__ import annotations

from circleup.common.v1 import actions_pb2
from circleup.group.v1 import group_pb2
from circleup_grpc import Conflict, InvalidArgument, NotFound

from . import reports
from .base import Methods
from .policy import Relation
from .store import parse_id, storable

SUBJECTS: dict[int, str] = {n: name.removeprefix("REPORT_SUBJECT_") for name, n in group_pb2.ReportSubject.items() if n}
CATEGORIES: dict[int, str] = {n: name.removeprefix("REPORT_CATEGORY_") for name, n in group_pb2.ReportCategory.items() if n}


class ReportMethods(Methods):
    async def CreateReport(self, request, context):
        """For current members. Group does not know photos and events: Media checks a photo when it is asked for it."""
        subject, category = SUBJECTS.get(request.subject), CATEGORIES.get(request.category)
        if subject is None or category is None:
            raise InvalidArgument("subject and category are required")
        details = request.details.strip()
        if len(details) > reports.DETAILS_LENGTH or not storable(details):
            raise InvalidArgument(f"details must be at most {reports.DETAILS_LENGTH} characters")
        action = actions_pb2.ACTION_GROUP_VIEW
        account_id, state = await self._require(request.group_id, action)
        group_id, subject_id = state.group.group_id, request.subject_id
        if subject != "ACCOUNT":
            key = parse_id(subject_id)
            if key is None or (subject == "GROUP" and key != group_id):
                raise InvalidArgument("subject_id is not valid")
            subject_id = str(key)
        elif subject_id == account_id:
            raise InvalidArgument("You cannot report yourself")
        async with self._deps.sessions.begin() as session:
            state = await self._lock(session, group_id, account_id, action)
            if subject == "ACCOUNT" and await self._groups.relation(session, state, subject_id) is Relation.NONE:
                raise NotFound("This account was never a member of the group", reason="NOT_A_MEMBER")
            report = await reports.add(session, subject=subject, subject_id=subject_id, group_id=group_id,
                                       reporter=account_id, category=category, details=details)
            if report is None:
                raise Conflict("The earlier report was closed at the same moment. Try again")
            return group_pb2.CreateReportResponse(report=reports.message(report))
