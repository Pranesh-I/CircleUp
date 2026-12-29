"""CU-064: who reviews which report, what administrators do with groups, and the audit entry of each action."""
from __future__ import annotations

import uuid

import pytest
from sqlalchemy import func
from test_admin_rules import admin_of, deliver, entries, new_organization
from test_invitations import outcomes, set_group
from test_leaving import requests
from test_reports import ACCOUNT, PHOTO, report

from circleup.common.v1 import audit_pb2
from circleup.group.v1 import group_pb2 as g
from circleup.identity.v1 import identity_pb2 as i
from group_svc import store

OUTSIDE = "PERMISSION_DENIED"
OPEN, REVIEWING, RESOLVED, DISMISSED = (
    g.ReportStatus.Value(f"REPORT_STATUS_{n}") for n in ("OPEN", "REVIEWING", "RESOLVED", "DISMISSED"))


async def group_in(world, organization_id="", **values) -> tuple[str, str, str]:
    """An active group: its ID, the owner and a member."""
    owner = world.person(organizations={organization_id: ("IN", i.ORGANIZATION_ROLE_MEMBER)} if organization_id else {})
    group_id = (await world.create(owner, organization_id=organization_id, **values)).group_id
    ann = world.person()
    await world.accept(ann, await world.invite(owner, group_id))
    return group_id, owner, ann


async def reported(world, organization_id="", subject=PHOTO) -> g.Report:
    group_id, owner, ann = await group_in(world, organization_id)
    return await report(world, ann, group_id, subject, owner if subject == ACCOUNT else str(uuid.uuid4()))


async def listed(world, actor, **values) -> g.ListReportsResponse:
    return await world.call(actor, "ListReports", g.ListReportsRequest(**values))


async def get(world, actor, report_id) -> g.Report:
    return (await world.call(actor, "GetReport", g.GetReportRequest(report_id=report_id))).report


async def review(world, actor, report_id) -> g.Report:
    return (await world.call(actor, "StartReportReview", g.StartReportReviewRequest(report_id=report_id))).report


async def resolve(world, actor, report_id, status=RESOLVED, resolution="warned") -> g.Report:
    return (await world.call(actor, "ResolveReport", g.ResolveReportRequest(
        report_id=report_id, status=status, resolution=resolution))).report


async def suspend(world, actor, group_id, reason="spam") -> g.Group:
    return (await world.call(actor, "SuspendGroup", g.SuspendGroupRequest(group_id=group_id, reason=reason))).group


async def reinstate(world, actor, group_id, reason="settled") -> g.Group:
    return (await world.call(actor, "ReinstateGroup", g.ReinstateGroupRequest(group_id=group_id, reason=reason))).group


async def groups(world, actor, **values) -> g.AdminListGroupsResponse:
    return await world.call(actor, "AdminListGroups", g.AdminListGroupsRequest(**values))


async def detail(world, actor, group_id) -> g.AdminGetGroupResponse:
    return await world.call(actor, "AdminGetGroup", g.AdminGetGroupRequest(group_id=group_id))


async def audited(world, target) -> list[g.AuditEntry]:
    return list((await entries(world, world.person(platform_admin=True), target_id=target)).entries)


# --- reports ---

async def test_who_handles_which_report(world, fails):
    mine, other = new_organization(), new_organization()
    people = {
        "admin": admin_of(world, mine), "foreign": admin_of(world, other), "platform": world.person(platform_admin=True),
        "member": world.person(organizations={mine: ("IN", i.ORGANIZATION_ROLE_MEMBER)}), "nobody": world.person()}
    for organization, handler in ((mine, "admin"), ("", "platform")):
        made = await reported(world, organization)
        for name, person in people.items():
            if name == handler:
                assert await get(world, person, made.report_id) == made
                assert (await listed(world, person)).reports[0] == made
                continue
            for call in (get, review, resolve):
                with fails(OUTSIDE):
                    await call(world, person, made.report_id)
            if name in ("member", "nobody"):
                with fails(OUTSIDE):
                    await listed(world, person)
            else:
                assert made not in (await listed(world, person)).reports
        assert (await get(world, people[handler], made.report_id)).status == OPEN and await audited(world, made.report_id) == []
        for unknown in (str(uuid.uuid4()), "", "a\0"):
            with fails(OUTSIDE):
                await get(world, people[handler], unknown)


async def test_reports_are_filtered_and_paged(world, fails):
    mine, second = new_organization(), new_organization()
    admin = admin_of(world, mine, second)
    made = [await reported(world, o) for o in (mine, second, mine, second)]
    await resolve(world, admin, made[2].report_id)

    async def ids(**values):
        return [r.report_id for r in (await listed(world, admin, **values)).reports]

    everything = [r.report_id for r in made[::-1]]
    assert await ids() == everything
    assert await ids(organization_id=mine) == [everything[1], everything[3]]
    assert await ids(status=OPEN, organization_id=mine) == [everything[3]]
    assert await ids(status=RESOLVED) == [everything[1]] and await ids(status=DISMISSED) == []
    first = await listed(world, admin, page_size=3)
    rest = await listed(world, admin, page_size=3, page_token=first.next_page_token)
    assert [r.report_id for r in (*first.reports, *rest.reports)] == everything and rest.next_page_token == ""
    with fails(OUTSIDE):
        await ids(organization_id=new_organization())
    with fails(OUTSIDE):  # a platform administrator does not read an organization's reports
        await listed(world, world.person(platform_admin=True), organization_id=mine)
    with fails("INVALID_ARGUMENT"):
        await ids(status=99)


@pytest.mark.parametrize("status", [RESOLVED, DISMISSED])
@pytest.mark.parametrize("reviewed", [True, False])
async def test_a_report_is_closed_once_and_audited(world, fails, status, reviewed):
    organization = new_organization()
    admin, made = admin_of(world, organization), await reported(world, organization)
    if reviewed:
        assert (await review(world, admin, made.report_id)).status == REVIEWING
        assert (await review(world, admin, made.report_id)).status == REVIEWING
    closed = await resolve(world, admin, made.report_id, status, " looked at ")
    assert (closed.status, closed.resolution, closed.HasField("resolve_time")) == (status, "looked at", True)
    for again in (review(world, admin, made.report_id), resolve(world, admin, made.report_id, status),
                  resolve(world, admin, made.report_id, DISMISSED if status == RESOLVED else RESOLVED)):
        with fails("FAILED_PRECONDITION", "REPORT_NOT_OPEN"):
            await again
    assert await get(world, admin, made.report_id) == closed
    entry, = await audited(world, made.report_id)
    assert (entry.operation, entry.actor_account_id, entry.reason, entry.report_id) == (
        audit_pb2.AUDIT_OPERATION_REPORT_RESOLVED, admin, "looked at", made.report_id)
    assert list((await entries(world, admin, target_id=made.report_id)).entries) == [entry]


async def test_the_resolution_is_checked(world, fails):
    organization = new_organization()
    admin, made = admin_of(world, organization), await reported(world, organization)
    for status, text in ((0, "x"), (OPEN, "x"), (REVIEWING, "x"), (99, "x"), (RESOLVED, " "), (DISMISSED, ""),
                         (RESOLVED, "x" * 501), (RESOLVED, "a\nb")):
        with fails("INVALID_ARGUMENT"):
            await resolve(world, admin, made.report_id, status, text)
    assert await get(world, admin, made.report_id) == made


async def test_of_two_administrators_one_closes_it(world):
    organization = new_organization()
    made = await reported(world, organization)
    admins = [admin_of(world, organization) for _ in range(4)]
    assert await outcomes(*(resolve(world, a, made.report_id, s) for a, s in zip(
        admins, (RESOLVED, DISMISSED) * 2, strict=True))) == [""] + ["REPORT_NOT_OPEN"] * 3
    assert len(await audited(world, made.report_id)) == 1


async def test_without_an_audit_entry_nothing_happens(world, fails, monkeypatch):
    organization = new_organization()
    admin, made = admin_of(world, organization), await reported(world, organization)

    async def broken(*_, **__):
        raise RuntimeError("no audit")

    with monkeypatch.context() as patch:
        patch.setattr("group_svc.audit.record", broken)
        for call in (resolve(world, admin, made.report_id), suspend(world, admin, made.group_id)):
            with fails("INTERNAL"):
                await call
    assert await get(world, admin, made.report_id) == made
    assert (await detail(world, admin, made.group_id)).group.status == g.GROUP_STATUS_ACTIVE
    assert await requests(world, made.group_id) == []


async def test_who_moderates_a_reported_photo(world, caller, fails):
    mine = new_organization()
    admin, foreign, platform = admin_of(world, mine), admin_of(world, new_organization()), world.person(platform_admin=True)
    inside, independent = await reported(world, mine), await reported(world)
    account = await reported(world, mine, ACCOUNT)

    async with caller("media-svc") as stub:
        async def ask(person, report_id) -> g.AuthorizeReportedPhotoResponse:
            return await stub.AuthorizeReportedPhoto(g.AuthorizeReportedPhotoRequest(account_id=person, report_id=report_id))

        def yes(made, organization):
            return g.AuthorizeReportedPhotoResponse(
                allowed=True, group_id=made.group_id, photo_id=made.subject_id, organization_id=organization)

        def no(reason):
            return g.AuthorizeReportedPhotoResponse(denial_reason=reason)

        assert await ask(admin, inside.report_id) == yes(inside, mine)
        assert await ask(platform, independent.report_id) == yes(independent, "")
        for person, report_id in ((platform, inside.report_id), (admin, independent.report_id), (foreign, inside.report_id),
                                  (world.person(), inside.report_id), (admin, account.report_id), (admin, str(uuid.uuid4())),
                                  (admin, "")):
            assert await ask(person, report_id) == no("PERMISSION_DENIED")
        await review(world, admin, inside.report_id)
        assert (await ask(admin, inside.report_id)).allowed
        await resolve(world, admin, inside.report_id)
        assert await ask(admin, inside.report_id) == no("REPORT_NOT_OPEN")
        assert await ask(foreign, inside.report_id) == no("PERMISSION_DENIED"), "says nothing about its status"
        assert await ask(str(uuid.uuid4()), independent.report_id) == no("ACCOUNT_NOT_ACTIVE")
        world.identity.people[platform].status = i.ACCOUNT_STATUS_SUSPENDED
        assert await ask(platform, independent.report_id) == no("ACCOUNT_NOT_ACTIVE")
        world.identity.down = True
        with fails("UNAVAILABLE"):
            await ask(platform, independent.report_id)


async def test_a_photo_action_of_media_is_readable_with_its_report(world):
    organization = new_organization()
    admin, made = admin_of(world, organization), await reported(world, organization)
    stored = await deliver(world, operation="AUDIT_OPERATION_REPORTED_PHOTO_DELETED", actor_account_id=admin,
                           target_id=made.subject_id, report_id=made.report_id, organization_ids=[organization])
    entry, = (await entries(world, admin, target_id=made.subject_id)).entries
    assert (entry.entry_id, entry.report_id) == (stored, made.report_id)


# --- groups ---

async def test_who_sees_and_suspends_which_group(world, fails):
    mine = new_organization()
    admin, platform = admin_of(world, mine), world.person(platform_admin=True)
    inside, owner, ann = await group_in(world, mine)
    independent, _, _ = await group_in(world)
    strangers = [admin_of(world, new_organization()), world.person(), owner]
    for group_id, managers, others in ((inside, (admin, platform), strangers), (independent, (platform,), [*strangers, admin])):
        for person in others:
            for call in (detail, suspend, reinstate):
                with fails(OUTSIDE):
                    await call(world, person, group_id)
        for person in managers:
            assert (await suspend(world, person, group_id)).status == g.GROUP_STATUS_SUSPENDED
            assert (await reinstate(world, person, group_id)).status == g.GROUP_STATUS_ACTIVE
        for unknown in (str(uuid.uuid4()), "", "a\0"):
            with fails(OUTSIDE):
                await detail(world, managers[0], unknown)
    shown = await detail(world, admin, inside)
    assert (shown.group.region, shown.group.organization_id, shown.group.member_count) == ("IN", mine, 2)
    assert {m.account_id: m.role for m in shown.members} == {owner: g.MEMBER_ROLE_OWNER, ann: g.MEMBER_ROLE_MEMBER}
    assert (await world.get(owner, inside)).region == "", "members are not told the region"


async def test_suspending_stops_the_group_and_its_sessions_once(world, fails):
    organization = new_organization()
    admin = admin_of(world, organization)
    group_id, owner, ann = await group_in(world, organization)
    link = await world.invite(owner, group_id)
    before = await world.get(owner, group_id)
    suspended = await suspend(world, admin, group_id)
    assert (suspended.status, suspended.version) == (g.GROUP_STATUS_SUSPENDED, before.version + 1)
    assert await suspend(world, admin, group_id) == suspended
    with fails("FAILED_PRECONDITION", "GROUP_NOT_ACTIVE"):
        await world.get(ann, group_id)
    with fails("FAILED_PRECONDITION", "GROUP_NOT_ACTIVE"):
        await world.accept(world.person(), link)
    await world.work()
    for service in (world.location, world.calls):
        assert service.about(group_id) == [("", "GROUP_NOT_ACTIVE")]
    assert (await reinstate(world, admin, group_id)).status == g.GROUP_STATUS_ACTIVE
    await reinstate(world, admin, group_id)
    assert (await world.get(ann, group_id)).member_count == 2
    log = await audited(world, group_id)
    assert [(e.operation, e.reason, e.actor_account_id) for e in log] == [
        (audit_pb2.AUDIT_OPERATION_GROUP_REINSTATED, "settled", admin),
        (audit_pb2.AUDIT_OPERATION_GROUP_SUSPENDED, "spam", admin)]
    assert list((await entries(world, admin, target_id=group_id)).entries) == log
    await suspend(world, admin, group_id)
    assert len(await requests(world, group_id)) == 4, "a second suspension has its own requests"


async def test_a_reason_is_needed_and_a_closed_group_stays_closed(world, fails):
    organization = new_organization()
    admin = admin_of(world, organization)
    group_id, _, _ = await group_in(world, organization)
    for call in (suspend, reinstate):
        for reason in ("", " ", "x" * 501, "a\nb"):
            with fails("INVALID_ARGUMENT"):
                await call(world, admin, group_id, reason)
    await set_group(world, group_id, close_time=func.now())
    for call in (suspend, reinstate):
        with fails("FAILED_PRECONDITION", "GROUP_NOT_ACTIVE"):
            await call(world, admin, group_id)
    assert await audited(world, group_id) == []


async def test_groups_are_searched_in_scope(world, fails, monkeypatch):
    mine, other = new_organization(), new_organization()
    admin, platform, word = admin_of(world, mine), world.person(platform_admin=True), uuid.uuid4().hex
    pending = await world.create(world.person(organizations={mine: ("IN", i.ORGANIZATION_ROLE_MEMBER)}),
                                 organization_id=mine, name=f"a {word.upper()} b")
    active, _, _ = await group_in(world, mine, name=f"{word}%")
    suspended, _, _ = await group_in(world, mine, name=word)
    closed, _, _ = await group_in(world, mine, name=word)
    foreign, _, _ = await group_in(world, other, name=word)
    independent, _, _ = await group_in(world, name=word)
    await set_group(world, suspended, suspend_time=func.now())
    await set_group(world, closed, close_time=func.now())

    async def ids(actor, **values):
        found, token = [], ""
        while True:
            page = await groups(world, actor, page_token=token, **values)
            found += [x.group_id for x in page.groups]
            token = page.next_page_token
            if not token:
                return found

    own = [closed, suspended, active, pending.group_id]

    async def check():
        for size in (1, 3, 4, 50):
            assert await ids(admin, page_size=size) == own
            assert await ids(platform, query=word, page_size=size) == [independent, foreign, *own]
            for status, group_id in (("PENDING", pending.group_id), ("ACTIVE", active), ("SUSPENDED", suspended),
                                     ("CLOSED", closed)):
                assert await ids(admin, status=f"GROUP_STATUS_{status}", page_size=size) == [group_id]
            assert await ids(admin, status="GROUP_STATUS_RESTRICTED", page_size=size) == []

    await check()
    monkeypatch.setattr(store, "SEARCH_BATCH", 2)
    monkeypatch.setattr(store, "SEARCH_BATCHES", 1)
    await check()  # the same groups when each search looks at only two
    assert await ids(platform, organization_id=other) == [foreign]
    assert await ids(admin, query=f"{word}%") == [active], "% is an ordinary character"
    assert await ids(admin, region="IN") == own and await ids(admin, region="US") == []
    assert (await groups(world, admin)).groups[0].region == "IN"
    with fails(OUTSIDE):
        await ids(admin, organization_id=other)
    with fails(OUTSIDE):
        await ids(world.person())
    for values in ({"status": 99}, {"query": "a\0"}, {"page_size": -1}, {"page_token": "x"}):
        with fails("INVALID_ARGUMENT"):
            await groups(world, admin, **values)


async def test_a_suspended_administrator_and_a_missing_identity_are_refused(world, fails):
    organization = new_organization()
    admin, made = admin_of(world, organization), await reported(world, organization)
    calls = [lambda: listed(world, admin), lambda: get(world, admin, made.report_id),
             lambda: review(world, admin, made.report_id),
             lambda: resolve(world, admin, made.report_id), lambda: groups(world, admin),
             lambda: detail(world, admin, made.group_id), lambda: suspend(world, admin, made.group_id),
             lambda: reinstate(world, admin, made.group_id)]
    world.identity.people[admin].status = i.ACCOUNT_STATUS_SUSPENDED
    for call in calls:
        with fails("PERMISSION_DENIED", "ACCOUNT_NOT_ACTIVE"):
            await call()
    world.identity.down = True
    for call in calls:
        with fails("UNAVAILABLE"):
            await call()
