"""CU-057: transfer, the last owner, closing, and the owner's account being deleted."""
from __future__ import annotations

import asyncio
import datetime as dt
import uuid

import pytest
from sqlalchemy import func, select, update
from test_addressed_invitations import new_address, send
from test_invitations import outcomes, set_group
from test_leaving import leave, requests, stays

from circleup.common.v1 import actions_pb2, events_pb2
from circleup.group.v1 import group_pb2 as g
from circleup.identity.v1 import identity_pb2 as i
from circleup_events import Consumer
from circleup_events.contract import EVENT_TYPES
from group_svc.models import Group, Invitation, InvitationAttempt, Membership, messaging


async def transfer(world, actor, group_id, target) -> g.Group:
    return (await world.call(actor, "TransferOwnership", g.TransferOwnershipRequest(
        group_id=group_id, new_owner_account_id=target))).group


async def close(world, actor, group_id) -> g.Group:
    return (await world.call(actor, "CloseGroup", g.CloseGroupRequest(group_id=group_id))).group


async def owner_of(world, group_id) -> tuple[str, bool, bool]:
    """The owner, whether that membership is current, and whether the group is closed."""
    async with world.sessions() as session:
        return tuple((await session.execute(
            select(Membership.account_id, Membership.end_time.is_(None), Group.close_time.is_not(None))
            .join(Group, Group.owner_membership_id == Membership.membership_id)
            .where(Group.group_id == uuid.UUID(group_id)))).one())


async def delete_account(world, account_id, event_id=None) -> str:
    """Deliver Identity's event as the broker would."""
    event_id = event_id or str(uuid.uuid4())
    event = events_pb2.DomainEvent(event_id=event_id, producer="identity-svc",
                                   account_deleted=events_pb2.AccountDeleted(account_id=account_id))
    consumer = Consumer(messaging, world.sessions, world.succession.event_handlers(), retry_seconds=0.01)
    done = asyncio.create_task(consumer.process(EVENT_TYPES["account_deleted"], event.SerializeToString(), "identity-svc"))
    assert await done
    return event_id


async def reports(world, account_id) -> list[str]:
    """The deletions of which Identity is told that this service is done."""
    async with world.sessions() as session:
        bodies = await session.scalars(select(messaging.outbox.c.body).where(
            messaging.outbox.c.routing_key == EVENT_TYPES["account_data_erased"].routing_key))
        found = [events_pb2.DomainEvent.FromString(body).account_data_erased for body in bodies]
    assert all(r.outcome == events_pb2.ERASURE_OUTCOME_ERASED and r.HasField("erase_time") for r in found)
    return [r.deletion_event_id for r in found if r.account_id == account_id]


async def joined_at(world, group_id, times: dict[str, int]):
    """Set join times, in minutes from a fixed moment."""
    async with world.sessions.begin() as session:
        for account_id, minute in times.items():
            await session.execute(update(Membership).where(
                Membership.group_id == uuid.UUID(group_id), Membership.account_id == account_id).values(
                join_time=dt.datetime(2026, 1, 1, 0, minute, tzinfo=dt.timezone.utc)))


# --- transfer ---

async def test_transfer_moves_every_right_of_the_owner(world, fails):
    group_id, (olga, ann, ben) = await world.group_of(3)
    before = await world.get(olga, group_id)
    after = await transfer(world, olga, group_id, ann)
    assert (after.owner_account_id, after.member_count, after.version) == (ann, 3, before.version + 1)
    with fails("PERMISSION_DENIED"):
        await world.remove(olga, group_id, ben)
    await world.remove(ann, group_id, ben)
    await leave(world, olga, group_id)
    assert (await world.get(ann, group_id)).member_count == 1


async def test_who_can_transfer_and_to_whom(world, fails):
    group_id, (olga, ann, ben) = await world.group_of(3)
    with fails("PERMISSION_DENIED"):
        await transfer(world, ann, group_id, ann)
    with fails("INVALID_ARGUMENT"):
        await transfer(world, olga, group_id, olga)
    await world.remove(olga, group_id, ben)
    for target in (ben, world.person(), "", "a\0"):
        with fails("NOT_FOUND", "NOT_A_MEMBER"):
            await transfer(world, olga, group_id, target)
    world.identity.people[ann].status = i.ACCOUNT_STATUS_SUSPENDED
    with fails("FAILED_PRECONDITION"):
        await transfer(world, olga, group_id, ann)
    world.identity.people[ann].status = i.ACCOUNT_STATUS_ACTIVE
    world.rules.rules.join_minimum_age = 25
    world.identity.people[ann].age = 20
    with fails("FAILED_PRECONDITION"):
        await transfer(world, olga, group_id, ann)
    world.identity.down = True
    with fails("UNAVAILABLE"):
        await transfer(world, olga, group_id, ann)
    assert await owner_of(world, group_id) == (olga, True, False)


async def test_simultaneous_changes_always_leave_exactly_one_current_owner(world):
    for _ in range(4):
        group_id, (olga, ann, ben) = await world.group_of(3)
        await outcomes(transfer(world, olga, group_id, ann), transfer(world, olga, group_id, ben),
                       leave(world, ann, group_id), leave(world, olga, group_id))
        owner, current, closed = await owner_of(world, group_id)
        assert current and not closed
        assert (await world.get(owner, group_id)).owner_account_id == owner


# --- closing ---

async def test_only_the_owner_as_the_last_member_closes(world, fails, caller):
    group_id, (olga, ann) = await world.group_of(2)
    with fails("PERMISSION_DENIED"):
        await close(world, ann, group_id)
    with fails("FAILED_PRECONDITION", "GROUP_HAS_MEMBERS"):
        await close(world, olga, group_id)
    await leave(world, ann, group_id)
    link = await world.invite(olga, group_id)
    await send(world, olga, group_id, new_address())
    closed = await close(world, olga, group_id)
    assert (closed.status, closed.member_count) == (g.GROUP_STATUS_CLOSED, 0)
    async with world.sessions() as session:
        open_ = await session.scalar(select(func.count()).select_from(Invitation).where(
            Invitation.group_id == uuid.UUID(group_id), Invitation.status == "PENDING"))
    assert open_ == 0
    with fails("NOT_FOUND", "INVITATION_INVALID"):
        await world.accept(ann, link)
    assert not (await world.call(olga, "ListMyGroups", g.ListMyGroupsRequest())).groups
    async with caller("expense-svc") as stub:  # debts stay: both can still settle, and do nothing else
        for person in (olga, ann):
            for action, allowed in ((actions_pb2.ACTION_SETTLEMENT_PROPOSE, True), (actions_pb2.ACTION_SETTLEMENT_DECIDE, True),
                                    (actions_pb2.ACTION_EXPENSE_CREATE, False), (actions_pb2.ACTION_GROUP_VIEW, False)):
                reply = await stub.Authorize(g.AuthorizeRequest(account_id=person, group_id=group_id, action=action))
                assert reply.allowed == allowed, action


@pytest.mark.parametrize("suspended", [False, True])
async def test_the_last_member_closes_the_group_by_leaving(world, suspended):
    group_id, (olga,) = await world.group_of(1)
    if suspended:
        await set_group(world, group_id, suspend_time=func.now())
    await leave(world, olga, group_id)
    assert await owner_of(world, group_id) == (olga, False, True)
    await leave(world, olga, group_id)


async def test_closing_and_joining_at_the_same_moment(world):
    for _ in range(4):
        group_id, (olga,) = await world.group_of(1)
        token = await world.invite(olga, group_id)
        await outcomes(close(world, olga, group_id), world.accept(world.person(), token))
        owner, current, closed = await owner_of(world, group_id)
        assert current != closed
        if not closed:
            assert (await world.get(owner, group_id)).member_count == 2


# --- the owner's account is deleted ---

async def test_the_group_passes_to_the_longest_standing_eligible_member(world):
    group_id, (olga, suspended, young, second, first) = await world.group_of(5)
    first, second = sorted((first, second))
    await joined_at(world, group_id, {olga: 0, suspended: 1, young: 2, second: 3, first: 3})
    world.identity.people[suspended].status = i.ACCOUNT_STATUS_SUSPENDED
    world.identity.people[young].age = 20
    world.rules.rules.join_minimum_age = 25
    event_id = await delete_account(world, olga)
    assert (await owner_of(world, group_id))[0] == olga, "an open group keeps an owner until the next one is known"
    await world.work()
    assert await owner_of(world, group_id) == (first, True, False), "on a tie the lower account ID"
    assert (await stays(world, group_id, olga))[0].end_time is not None
    version = (await world.get(first, group_id)).version
    await delete_account(world, olga, event_id)
    await delete_account(world, olga)
    await world.work()
    assert (await world.get(first, group_id)).version == version, "the same event again changes nothing"
    await world.work()
    assert (olga, "ACCOUNT_DELETED") in world.location.about(group_id)


async def test_the_decision_waits_for_identity(world):
    group_id, (olga, ann, _) = await world.group_of(3)
    world.identity.down = True
    await delete_account(world, olga)
    for _ in range(2):
        await world.work()
        assert await owner_of(world, group_id) == (olga, True, False)
    world.identity.down = False
    await world.work()
    assert await owner_of(world, group_id) == (ann, True, False)


async def test_without_an_eligible_member_the_group_closes(world, caller):
    group_id, (olga, ann, ben) = await world.group_of(3)
    for person in (ann, ben):
        world.identity.people[person].status = i.ACCOUNT_STATUS_SUSPENDED
    await delete_account(world, olga)
    await world.work()
    assert (await owner_of(world, group_id))[1:] == (False, True)
    assert all([(await stays(world, group_id, p))[0].end_time for p in (olga, ann, ben)])
    await world.work()
    assert ("", "GROUP_NOT_ACTIVE") in world.calls.about(group_id)
    world.identity.people[ann].status = i.ACCOUNT_STATUS_ACTIVE
    async with caller("expense-svc") as stub:
        reply = await stub.Authorize(g.AuthorizeRequest(
            account_id=ann, group_id=group_id, action=actions_pb2.ACTION_SETTLEMENT_PROPOSE))
    assert reply.allowed, "the debt stays"


async def test_a_change_during_the_decision_repeats_it(world):
    group_id, (olga, ann, ben) = await world.group_of(3)
    await delete_account(world, olga)

    async def ann_leaves():
        async with asyncio.timeout(5):
            await leave(world, ann, group_id)

    world.identity.meanwhile_batch = ann_leaves
    await world.work()
    assert (await owner_of(world, group_id))[0] == olga, "Ann had just left, so she did not become owner"
    await world.work()
    assert await owner_of(world, group_id) == (ben, True, False)


async def test_a_deleted_member_leaves_and_their_invitations_end(world):
    group_id, (olga, ann, ben) = await world.group_of(3)
    await transfer(world, olga, group_id, ann)
    await world.invite(ann, group_id)
    await send(world, ann, group_id, new_address())
    await transfer(world, ann, group_id, olga)
    await delete_account(world, ann)
    assert (await stays(world, group_id, ann))[0].end_time is not None
    assert (await owner_of(world, group_id))[0] == olga and (await world.get(ben, group_id)).member_count == 2
    async with world.sessions() as session:
        statuses = list(await session.scalars(select(Invitation.status).where(Invitation.inviter_account_id == ann)))
        attempts = await session.scalar(select(func.count()).select_from(InvitationAttempt).where(
            InvitationAttempt.account_id == ann))
    assert statuses == ["REVOKED"] * 2 and attempts == 0
    assert {j.payload["reason"] for j in await requests(world, group_id)} == {"ACCOUNT_DELETED"}


async def test_the_report_waits_until_every_owned_group_has_another_owner(world):
    first, (olga, ann) = await world.group_of(2)
    second, (ben, _) = await world.group_of(2)
    await world.accept(olga, await world.invite(ben, second))
    await transfer(world, ben, second, olga)
    world.identity.down = True
    event_id = await delete_account(world, olga)
    await world.work()
    assert await reports(world, olga) == []
    await delete_account(world, olga, event_id)  # sent again, while the groups still wait
    assert await reports(world, olga) == []
    world.identity.down = False
    await world.work()
    assert (await owner_of(world, first))[0] == ann and (await owner_of(world, second))[0] != olga
    assert await reports(world, olga) == [event_id], "once, after the last group"
    await delete_account(world, olga, event_id)
    assert await reports(world, olga) == [event_id] * 2, "the same report again"


async def test_two_groups_that_are_passed_on_at_the_same_moment_give_a_report(world):
    for _ in range(4):
        first, (olga, _) = await world.group_of(2)
        second, (ben, _) = await world.group_of(2)
        await world.accept(olga, await world.invite(ben, second))
        await transfer(world, ben, second, olga)
        event_id = await delete_account(world, olga)
        await asyncio.gather(world.work(), world.work())
        assert await reports(world, olga) == [event_id]


async def test_an_account_without_groups_is_reported_at_once(world):
    person = world.person()
    event_id = await delete_account(world, person)
    assert await reports(world, person) == [event_id]
