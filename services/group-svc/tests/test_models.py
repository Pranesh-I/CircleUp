"""CU-032: what the database itself guarantees, whatever the code does."""
from __future__ import annotations

import datetime as dt
import uuid

import pytest
from sqlalchemy import insert, select, text, update
from sqlalchemy.exc import IntegrityError

from group_svc.models import Group, Invitation, Membership

NOW = dt.datetime.now(dt.timezone.utc)


async def add_group(session, *, account="owner", **values):
    group_id, membership_id = uuid.uuid4(), uuid.uuid4()
    await session.execute(insert(Group).values(
        {"group_id": group_id, "name": "Trip", "region": "IN", "owner_membership_id": membership_id} | values))
    await session.execute(insert(Membership).values(membership_id=membership_id, group_id=group_id, account_id=account))
    await check(session)
    return group_id, membership_id


async def check(session):
    """Run the checks that a commit would run."""
    await session.execute(text("SET CONSTRAINTS ALL IMMEDIATE"))
    await session.execute(text("SET CONSTRAINTS ALL DEFERRED"))


async def refused(session, statement, constraint):
    with pytest.raises(IntegrityError, match=constraint):
        async with session.begin_nested():
            await session.execute(statement)
            await check(session)


async def test_open_group_always_has_one_owner_who_is_a_current_member(db_session):
    group_id, owner = await add_group(db_session)
    other_group, other_owner = await add_group(db_session)
    constraint = "fk_groups_owner_memberships"
    this = update(Group).where(Group.group_id == group_id)
    await refused(db_session, this.values(owner_membership_id=uuid.uuid4()), constraint)
    await refused(db_session, this.values(owner_membership_id=other_owner), constraint)
    left = update(Membership).where(Membership.membership_id == owner).values(end_time=text("now()"))
    await refused(db_session, left, constraint)
    await refused(db_session, insert(Group).values(
        group_id=uuid.uuid4(), name="x", region="IN", owner_membership_id=uuid.uuid4()), constraint)

    # A transfer and the old owner's exit fit in one transaction.
    successor = uuid.uuid4()
    await db_session.execute(insert(Membership).values(membership_id=successor, group_id=group_id, account_id="b"))
    await db_session.execute(update(Membership).where(Membership.membership_id == owner).values(end_time=text("now()")))
    await db_session.execute(this.values(owner_membership_id=successor))
    await check(db_session)
    # A closed group needs no owner.
    await db_session.execute(update(Group).where(Group.group_id == other_group).values(close_time=text("now()")))
    await db_session.execute(update(Membership).where(Membership.membership_id == other_owner).values(end_time=text("now()")))
    await check(db_session)


async def test_one_current_membership_per_account_and_former_ones_are_kept(db_session):
    group_id, _ = await add_group(db_session)
    join = insert(Membership).values(group_id=group_id, account_id="b")
    await db_session.execute(join.values(membership_id=uuid.uuid4()))
    await refused(db_session, join.values(membership_id=uuid.uuid4()), "uq_memberships_current")
    await db_session.execute(update(Membership).where(Membership.account_id == "b").values(end_time=text("now()")))
    await db_session.execute(join.values(membership_id=uuid.uuid4()))
    rows = (await db_session.scalars(select(Membership.active).where(Membership.account_id == "b"))).all()
    assert sorted(rows) == [False, True]


@pytest.mark.parametrize(("values", "constraint"), [
    ({"name": ""}, "name_length"), ({"name": "x" * 101}, "name_length"),
    ({"description": "x" * 1001}, "description_length"), ({"region": ""}, "region_known"),
    ({"organization_id": ""}, "organization_not_empty"), ({"version": 0}, "version_positive")])
async def test_group_values_are_checked(db_session, values, constraint):
    group_id, _ = await add_group(db_session)
    await refused(db_session, update(Group).where(Group.group_id == group_id).values(**values), constraint)


async def test_invitation_values_are_checked(db_session):
    group_id, _ = await add_group(db_session)

    def invite(**values):
        return insert(Invitation).values({
            "invitation_id": uuid.uuid4(), "group_id": group_id, "inviter_account_id": "owner", "channel": "LINK",
            "token_hash": b"h" * 32, "expire_time": NOW + dt.timedelta(days=1)} | values)

    await db_session.execute(invite())
    await refused(db_session, invite(), "uq_invitations_token_hash")
    for values, constraint in (
        ({"token_hash": b"plain token"}, "token_is_sha256"), ({"status": "USED"}, "status_known"),
        ({"channel": "FAX"}, "channel_known"), ({"expire_time": NOW - dt.timedelta(days=1)}, "expires_after_creation"),
        ({"status": "ACCEPTED"}, "response_complete"), ({"responder_account_id": "b"}, "response_complete"),
        ({"group_id": uuid.uuid4()}, "fk_invitations_group_id_groups"),
    ):
        await refused(db_session, invite(**{"token_hash": uuid.uuid4().bytes * 2} | values), constraint)

    addressed = {"channel": "EMAIL", "token_hash": None, "contact_reference": b"r" * 32, "address": "a@b.co",
                 "address_hint": "a***@b.co"}
    await db_session.execute(invite(**addressed))
    answered = {"responder_account_id": "b", "respond_time": NOW}
    for values, constraint in (
        ({}, "uq_invitations_group_id_contact_reference"), ({"contact_reference": b"short"}, "reference_length"),
        ({"token_hash": b"x" * 32}, "credential_matches_channel"), ({"address_hint": None}, "credential_matches_channel"),
        ({"status": "REVOKED", "contact_reference": None}, "contact_only_while_pending"),
        ({"status": "ACCEPTED", "address": None, **answered}, "contact_only_while_pending"),
    ):
        await refused(db_session, invite(**{**addressed, "contact_reference": b"s" * 32} | values
                                         if values else addressed), constraint)
