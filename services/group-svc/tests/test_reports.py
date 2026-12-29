"""CU-063: who can report what, and how a report's status can change."""
from __future__ import annotations

import asyncio
import uuid

import pytest
from sqlalchemy import func, select, update
from sqlalchemy.exc import DBAPIError
from test_invitations import set_group

from circleup.group.v1 import group_pb2 as g
from circleup_grpc import ServiceError
from group_svc import reports
from group_svc.models import Report

ACCOUNT, GROUP, PHOTO, EVENT = (g.ReportSubject.Value(f"REPORT_SUBJECT_{n}") for n in ("ACCOUNT", "GROUP", "PHOTO", "EVENT"))


async def report(world, actor, group_id, subject, subject_id, **values) -> g.Report:
    values = {"category": "REPORT_CATEGORY_SPAM"} | values
    return (await world.call(actor, "CreateReport", g.CreateReportRequest(
        group_id=group_id, subject=subject, subject_id=subject_id, **values))).report


async def count(world, group_id) -> int:
    async with world.sessions() as session:
        return await session.scalar(select(func.count()).select_from(Report).where(Report.group_id == uuid.UUID(group_id)))


async def test_a_member_reports_every_kind_of_subject(world):
    group_id, (olga, ann, former) = await world.group_of(3)
    await world.remove(olga, group_id, former)
    for subject, subject_id in ((ACCOUNT, olga), (ACCOUNT, former), (GROUP, group_id), (PHOTO, str(uuid.uuid4())),
                                (EVENT, str(uuid.uuid4()))):
        for category in ("HARASSMENT", "INAPPROPRIATE_CONTENT", "SPAM", "SAFETY", "OTHER"):
            made = await report(world, ann, group_id, subject, subject_id, category=f"REPORT_CATEGORY_{category}",
                                details=" Look\n ")
            assert (made.subject, made.subject_id, made.group_id) == (subject, subject_id, group_id)
            assert made.reporter_account_id == ann
            assert (made.status, made.details, made.resolution) == (g.REPORT_STATUS_OPEN, "Look", "")
            assert made.create_time.seconds and not made.HasField("resolve_time")
            async with world.sessions.begin() as session:  # closed, so that the next category is a new report
                stored = await session.get(Report, uuid.UUID(made.report_id), with_for_update=True)
                assert stored.category == category
                await reports.close(session, stored, "admin", "DISMISSED", "test")
    assert await count(world, group_id) == 25


async def test_only_a_current_member_of_an_open_group_reports(world, fails):
    group_id, (olga, ann, former) = await world.group_of(3)
    await world.remove(olga, group_id, former)
    for person in (former, world.person()):
        with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
            await report(world, person, group_id, PHOTO, str(uuid.uuid4()))
    await set_group(world, group_id, suspend_time=func.now())
    with fails("FAILED_PRECONDITION", "GROUP_NOT_ACTIVE"):
        await report(world, ann, group_id, GROUP, group_id)
    assert await count(world, group_id) == 0


async def test_the_request_is_checked(world, fails):
    group_id, (olga, ann) = await world.group_of(2)
    other = await world.create(world.person())
    for subject, subject_id, values in (
            (0, ann, {}), (99, ann, {}), (ACCOUNT, ann, {"category": 0}), (ACCOUNT, ann, {"category": 99}), (ACCOUNT, olga, {}),
            (GROUP, other.group_id, {}), (GROUP, "", {}), (PHOTO, "photo", {}), (EVENT, "", {}),
            (ACCOUNT, ann, {"details": "x" * 2001}), (ACCOUNT, ann, {"details": "a\0b"})):
        with fails("INVALID_ARGUMENT"):
            await report(world, olga, group_id, subject, subject_id, **values)
    for stranger in (other.owner_account_id, str(uuid.uuid4()), "", "a\0"):
        with fails("NOT_FOUND", "NOT_A_MEMBER"):
            await report(world, olga, group_id, ACCOUNT, stranger)


async def test_reporting_again_returns_the_unresolved_report(world):
    group_id, (olga, ann, ben) = await world.group_of(3)
    made = await asyncio.gather(*(report(world, olga, group_id, ACCOUNT, ann) for _ in range(5)))
    assert len({m.report_id for m in made}) == 1
    assert (await report(world, ben, group_id, ACCOUNT, ann)).report_id != made[0].report_id, "another person's is separate"
    assert await count(world, group_id) == 2


async def test_status_moves_only_forward_and_a_closed_report_never_changes(world):
    group_id, (olga, ann) = await world.group_of(2)
    key = uuid.UUID((await report(world, olga, group_id, ACCOUNT, ann)).report_id)

    async def change(function, *args):
        async with world.sessions.begin() as session:
            await function(session, await session.get(Report, key, with_for_update=True), *args)

    async def force(**values):
        async with world.sessions.begin() as session:
            await session.execute(update(Report).where(Report.report_id == key).values(**values))

    await change(reports.start_review, "admin-1")
    await change(reports.start_review, "admin-2")
    async with world.sessions() as session:
        stored = await session.get(Report, key)
        assert (stored.status, stored.reviewer_account_id) == ("REVIEWING", "admin-1")
    with pytest.raises(DBAPIError, match="reopened"):
        await force(status="OPEN")
    with pytest.raises(DBAPIError, match="resolution_complete"):
        await force(status="RESOLVED")
    await change(reports.close, "admin-1", "RESOLVED", "warned")
    for function, args in ((reports.start_review, ["a"]), (reports.close, ["a", "DISMISSED", "x"])):
        with pytest.raises(ServiceError) as info:
            await change(function, *args)
        assert info.value.reason == "REPORT_NOT_OPEN"
    for values in ({"status": "REVIEWING"}, {"resolution": "other"}, {"status": "DISMISSED"}):
        with pytest.raises(DBAPIError, match="reopened"):
            await force(**values)
