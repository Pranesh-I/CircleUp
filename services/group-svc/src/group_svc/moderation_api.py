"""RPC handlers for administrators: reports, reported photos and groups (CU-064).

An organization's administrators handle the reports of its groups. Platform administrators handle those of groups
without an organization, but may see, suspend and reinstate every group. Each action commits with its audit entry.
"""
from __future__ import annotations

from sqlalchemy import func
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.common.v1 import audit_pb2
from circleup.group.v1 import group_pb2
from circleup_grpc import InvalidArgument, ServiceError, Unavailable

from . import admin, audit, lifecycle, paging, policy, reports
from .admin import Authority
from .base import Methods
from .models import Report
from .store import State, parse_id, storable

STATUSES: dict[int, str] = {n: name.removeprefix("REPORT_STATUS_") for name, n in group_pb2.ReportStatus.items() if n}
CLOSING = (group_pb2.REPORT_STATUS_RESOLVED, group_pb2.REPORT_STATUS_DISMISSED)


class ModerationMethods(Methods):
    # --- reports ---

    async def _report(self, session: AsyncSession, who: Authority, report_id: str, *,
                      lock: bool = False) -> tuple[Report, str | None]:
        """The report and its group's organization. Outside the scope it looks like an unknown one."""
        found = await reports.find(session, report_id, lock=lock)
        if found is None or not who.handles(found[1]):
            raise admin.refused()
        return found

    async def ListReports(self, request, context):
        size, after = paging.read(request.page_size, request.page_token)
        if request.status and request.status not in STATUSES:
            raise InvalidArgument("status is unknown")
        who = await admin.authority(self._deps.identity)
        organizations, independent = set(who.organizations), who.platform
        if request.organization_id:
            if not who.handles(request.organization_id):
                raise admin.refused()
            organizations, independent = {request.organization_id}, False
        async with self._deps.sessions() as session:
            found = await reports.search(session, organization_ids=organizations, independent=independent,
                                         status=STATUSES.get(request.status, ""), after=after, limit=size + 1)
        page = found[:size]
        return group_pb2.ListReportsResponse(
            reports=[reports.message(r) for r in page],
            next_page_token=paging.token((page[-1].create_time, page[-1].report_id)) if len(found) > size else "")

    async def GetReport(self, request, context):
        who = await admin.authority(self._deps.identity)
        async with self._deps.sessions() as session:
            report, _ = await self._report(session, who, request.report_id)
        return group_pb2.GetReportResponse(report=reports.message(report))

    async def StartReportReview(self, request, context):
        who = await admin.authority(self._deps.identity)
        async with self._deps.sessions.begin() as session:
            report, _ = await self._report(session, who, request.report_id, lock=True)
            await reports.start_review(session, report, who.account_id)
            return group_pb2.StartReportReviewResponse(report=reports.message(report))

    async def ResolveReport(self, request, context):
        if request.status not in CLOSING:
            raise InvalidArgument("status must be RESOLVED or DISMISSED")
        resolution = admin.clean_reason(request.resolution, "resolution")
        who = await admin.authority(self._deps.identity)
        async with self._deps.sessions.begin() as session:
            report, organization_id = await self._report(session, who, request.report_id, lock=True)
            await reports.close(session, report, who.account_id, STATUSES[request.status], resolution)
            await audit.record(
                session, audit_pb2.AUDIT_OPERATION_REPORT_RESOLVED, actor=who.account_id, target=str(report.report_id),
                reason=resolution, organization_ids=[organization_id] if organization_id else [],
                report_id=str(report.report_id) if report.subject == "PHOTO" else "")
            return group_pb2.ResolveReportResponse(report=reports.message(report))

    async def AuthorizeReportedPhoto(self, request, context):
        try:
            who = await admin.authority(self._deps.identity, request.account_id)
            async with self._deps.sessions() as session:
                report, organization_id = await self._report(session, who, request.report_id)
        except Unavailable:
            raise  # no answer is not a permission
        except ServiceError as refusal:
            return group_pb2.AuthorizeReportedPhotoResponse(denial_reason=refusal.reason)
        if report.subject != "PHOTO":
            return group_pb2.AuthorizeReportedPhotoResponse(denial_reason=admin.refused().reason)
        if report.status not in reports.UNRESOLVED:
            return group_pb2.AuthorizeReportedPhotoResponse(denial_reason=reports.not_open().reason)
        return group_pb2.AuthorizeReportedPhotoResponse(
            allowed=True, group_id=str(report.group_id), photo_id=report.subject_id, organization_id=organization_id or "")

    # --- groups ---

    async def _managed(self, session: AsyncSession, who: Authority, group_id: str, *, lock: bool = False) -> State:
        state = await self._groups.state(session, parse_id(group_id), lock=lock)
        if state is None or not who.manages(state.group.organization_id):
            raise admin.refused()
        return state

    async def AdminListGroups(self, request, context):
        size, after = paging.read(request.page_size, request.page_token)
        if request.status not in group_pb2.GroupStatus.values():
            raise InvalidArgument("status is unknown")
        if not all(storable(v) for v in (request.query, request.region, request.organization_id)):
            raise InvalidArgument("The filter is not valid")
        who = await admin.authority(self._deps.identity)
        organizations = None if who.platform else set(who.organizations)
        if request.organization_id:
            if not who.manages(request.organization_id):
                raise admin.refused()
            organizations = {request.organization_id}
        async with self._deps.sessions() as session:
            page, following = await self._groups.search(
                session, organization_ids=organizations, region=request.region, name=request.query.strip(),
                status=request.status, after=after, limit=size)
        return group_pb2.AdminListGroupsResponse(
            groups=[state.admin_message() for state in page], next_page_token=paging.token(following) if following else "")

    async def AdminGetGroup(self, request, context):
        who = await admin.authority(self._deps.identity)
        async with self._deps.sessions() as session:
            state = await self._managed(session, who, request.group_id)
            members = await self._groups.members(session, state.group.group_id)
        return group_pb2.AdminGetGroupResponse(group=state.admin_message(), members=[state.role(m) for m in members])

    async def SuspendGroup(self, request, context):
        return group_pb2.SuspendGroupResponse(group=await self._suspend(request, True))

    async def ReinstateGroup(self, request, context):
        return group_pb2.ReinstateGroupResponse(group=await self._suspend(request, False))

    async def _suspend(self, request, suspended: bool) -> group_pb2.Group:
        """Audited once: repeating it changes nothing. A suspension also ends everybody's sharing and calls."""
        reason = admin.clean_reason(request.reason)
        who = await admin.authority(self._deps.identity)
        async with self._deps.sessions.begin() as session:
            state = await self._managed(session, who, request.group_id, lock=True)
            group = state.group
            if group.close_time is not None:
                raise policy.denied("GROUP_NOT_ACTIVE")
            if (group.suspend_time is not None) != suspended:
                was = state.status
                group.suspend_time = func.now() if suspended else None
                await lifecycle.changed(self._groups, session, state, was)
                await audit.record(
                    session, audit_pb2.AUDIT_OPERATION_GROUP_SUSPENDED if suspended
                    else audit_pb2.AUDIT_OPERATION_GROUP_REINSTATED,
                    actor=who.account_id, target=str(group.group_id), reason=reason,
                    organization_ids=[group.organization_id] if group.organization_id else [])
            now = await self._groups.state(session, group.group_id)
            if now is None:
                raise admin.refused()
            return now.admin_message()
