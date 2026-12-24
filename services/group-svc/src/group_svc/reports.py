"""Reports in Group's own database, and the only ways their status can change."""
from __future__ import annotations

import uuid
from collections.abc import Collection

from sqlalchemy import ARRAY, Text, any_, func, literal, or_, select, text, tuple_
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.group.v1 import group_pb2
from circleup_grpc import FailedPrecondition

from .models import Group, Report
from .store import Position, parse_id

DETAILS_LENGTH = 2000
UNRESOLVED = ("OPEN", "REVIEWING")


def not_open() -> FailedPrecondition:
    return FailedPrecondition("The report is closed", reason="REPORT_NOT_OPEN")


async def add(session: AsyncSession, *, subject: str, subject_id: str, group_id: uuid.UUID, reporter: str, category: str,
              details: str) -> Report | None:
    """Store a report. An unresolved one by this person about the same subject is returned instead, unchanged.

    None if that one was closed at this very moment.
    """
    await session.execute(insert(Report).values(
        report_id=uuid.uuid4(), subject=subject, subject_id=subject_id, group_id=group_id, reporter_account_id=reporter,
        category=category, details=details,
    ).on_conflict_do_nothing(index_elements=["reporter_account_id", "group_id", "subject", "subject_id"],
                             index_where=text("resolve_time IS NULL")))
    return (await session.scalars(select(Report).where(
        Report.reporter_account_id == reporter, Report.group_id == group_id, Report.subject == subject,
        Report.subject_id == subject_id, Report.resolve_time.is_(None)))).one_or_none()


async def start_review(session: AsyncSession, report: Report, reviewer: str) -> None:
    """OPEN to REVIEWING. Repeating it changes nothing. ``report`` must be locked."""
    if report.status not in UNRESOLVED:
        raise not_open()
    if report.status == "OPEN":
        report.status, report.reviewer_account_id, report.review_time = "REVIEWING", reviewer, func.now()
        await session.flush()
        await session.refresh(report)


async def close(session: AsyncSession, report: Report, resolver: str, status: str, resolution: str) -> None:
    """To RESOLVED or DISMISSED, for good. ``report`` must be locked."""
    if report.status not in UNRESOLVED:
        raise not_open()
    report.status, report.resolver_account_id, report.resolution = status, resolver, resolution
    report.resolve_time = func.now()
    await session.flush()
    await session.refresh(report)


async def find(session: AsyncSession, report_id: str, *, lock: bool = False) -> tuple[Report, str | None] | None:
    """A report and the organization of its group."""
    key = parse_id(report_id)
    if key is None:
        return None
    query = select(Report, Group.organization_id).join(Group, Group.group_id == Report.group_id).where(Report.report_id == key)
    row = (await session.execute(query.with_for_update(of=Report) if lock else query)).one_or_none()
    return (row[0], row[1]) if row else None


async def search(session: AsyncSession, *, organization_ids: Collection[str], independent: bool, status: str,
                 after: Position | None, limit: int) -> list[Report]:
    """Reports from groups of these organizations and, if ``independent``, from groups of none. Newest first."""
    scope = Group.organization_id == any_(literal(sorted(organization_ids), ARRAY(Text)))
    query = select(Report).join(Group, Group.group_id == Report.group_id).where(
        or_(scope, Group.organization_id.is_(None)) if independent else scope)
    if status:
        query = query.where(Report.status == status)
    if after:
        query = query.where(tuple_(Report.create_time, Report.report_id) < after)
    return list(await session.scalars(query.order_by(Report.create_time.desc(), Report.report_id.desc()).limit(limit)))


def message(report: Report) -> group_pb2.Report:
    return group_pb2.Report(
        report_id=str(report.report_id), subject=f"REPORT_SUBJECT_{report.subject}", subject_id=report.subject_id,
        group_id=str(report.group_id), reporter_account_id=report.reporter_account_id, details=report.details,
        status=f"REPORT_STATUS_{report.status}", resolution=report.resolution, create_time=report.create_time,
        resolve_time=report.resolve_time, category=f"REPORT_CATEGORY_{report.category}")
