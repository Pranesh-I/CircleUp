"""CU-025, CU-026: rule scopes, the default seed, composition and GetRegistrationRules."""
from __future__ import annotations

import uuid

import grpc
import pytest
from sqlalchemy import delete, event, text, update
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.ext.asyncio import async_sessionmaker

from circleup.group.v1 import group_pb2 as pb
from circleup.group.v1 import group_pb2_grpc
from circleup_grpc import error_reason, secure_channel
from circleup_grpc.testing import client_tls, serve
from group_svc import rule_store
from group_svc.app import Dependencies
from group_svc.models import ActiveRules, RuleRevision
from group_svc.rules import StoredRules
from group_svc.service import GroupService


async def publish(session, scope: str, scope_id: str, **rules) -> RuleRevision:
    revision = RuleRevision(scope=scope, scope_id=scope_id, reason="test", **rules)
    session.add(revision)
    await session.flush()
    await session.merge(ActiveRules(scope=scope, scope_id=scope_id, revision_id=revision.revision_id))
    await session.flush()
    return revision


async def test_seed_holds_the_approved_defaults(db_session):
    seed = await rule_store.current(db_session, "GLOBAL")
    assert (seed.revision, seed.reason, seed.author_account_id) == (1, "Approved V1 defaults", None)
    assert rule_store.to_message(seed) == pb.RuleSet(
        registration_minimum_age=18, join_minimum_age=18, group_minimum_size=2, group_maximum_size=20,
        location_enabled=True, images_enabled=True, expenses_enabled=True, calls_enabled=True, events_enabled=True,
        accepted_image_types=[pb.IMAGE_TYPE_JPEG, pb.IMAGE_TYPE_PNG, pb.IMAGE_TYPE_WEBP], maximum_image_bytes=10_000_000,
        group_storage_bytes=1_000_000_000, maximum_call_participants=8, maximum_call_duration_seconds=3600)
    assert await rule_store.current(db_session, "REGION", "IN") is None


async def test_strictest_scope_wins(db_session):
    await publish(db_session, "REGION", "IN", registration_minimum_age=21, registration_maximum_age=60, group_maximum_size=30)
    await publish(db_session, "ORGANIZATION", "o1", registration_minimum_age=19, registration_maximum_age=50,
                  calls_enabled=False, accepted_image_types=["PNG"], maximum_call_participants=4)
    last = await publish(db_session, "REGION", "US", registration_minimum_age=25)
    rules, revision = await rule_store.compose(db_session, "IN", ["o1"])
    assert (rules.registration_minimum_age, rules.registration_maximum_age, rules.group_maximum_size) == (21, 50, 20)
    assert not rules.calls_enabled and rules.events_enabled and rules.maximum_call_participants == 4
    assert list(rules.accepted_image_types) == [pb.IMAGE_TYPE_PNG] and revision == last.revision - 1
    plain, revision = await rule_store.compose(db_session, "FR", ["unknown"])
    assert plain.registration_minimum_age == 18 and not plain.HasField("registration_maximum_age") and revision == 1


async def test_a_new_revision_applies_at_once_and_the_old_one_stays(db_session):
    first = await publish(db_session, "REGION", "IN", registration_minimum_age=21)
    second = await publish(db_session, "REGION", "IN", registration_minimum_age=20)
    assert second.revision > first.revision
    assert (await rule_store.current(db_session, "REGION", "IN")).revision_id == second.revision_id
    assert (await rule_store.compose(db_session, "IN")).rules.registration_minimum_age == 20
    assert await db_session.get(RuleRevision, first.revision_id) is first


def test_no_common_image_type_turns_images_off():
    sets = [{"images_enabled": True, "accepted_image_types": [t]} for t in ("PNG", "JPEG")]
    assert not rule_store.combine(sets).images_enabled


@pytest.mark.parametrize(("scope", "scope_id", "rules"), [
    ("REGION", "IN", {"registration_minimum_age": 17}), ("REGION", "IN", {"join_minimum_age": 0}),
    ("REGION", "IN", {"registration_minimum_age": 30, "registration_maximum_age": 20}),
    ("REGION", "IN", {"group_minimum_size": 1}),
    ("REGION", "IN", {"accepted_image_types": ["GIF"]}), ("REGION", "", {}), ("GLOBAL", "IN", {}), ("GROUP", "g1", {}),
    ("GLOBAL", "", {"registration_minimum_age": 18})])
async def test_database_refuses_bad_revisions(db_session, scope, scope_id, rules):
    with pytest.raises(IntegrityError):
        await publish(db_session, scope, scope_id, **rules)


@pytest.mark.parametrize("statement", [update(RuleRevision).values(registration_minimum_age=99), delete(RuleRevision)])
async def test_published_rules_cannot_be_changed(db_session, statement):
    await db_session.execute(delete(ActiveRules))
    with pytest.raises(DBAPIError, match="immutable"):
        await db_session.execute(statement)


async def test_a_pointer_cannot_leave_its_scope(db_session):
    revision = await publish(db_session, "REGION", "IN", registration_minimum_age=21)
    db_session.add(ActiveRules(scope="REGION", scope_id="US", revision_id=revision.revision_id))
    with pytest.raises(IntegrityError):
        await db_session.flush()


async def test_nothing_is_decided_without_global_rules(db_session):
    await db_session.execute(text("DELETE FROM active_rules"))
    with pytest.raises(RuntimeError):
        await rule_store.compose(db_session, "IN")


async def test_get_registration_rules(db_session, pki):
    await publish(db_session, "ORGANIZATION", "o1", registration_minimum_age=21, registration_maximum_age=40, join_minimum_age=30)
    bind = db_session.bind
    sessions = async_sessionmaker(bind, expire_on_commit=False, join_transaction_mode="create_savepoint")
    handler = GroupService(Dependencies(sessions, None, StoredRules()))
    register = [lambda s: group_pb2_grpc.add_GroupServiceServicer_to_server(handler, s)]
    async with serve("group-svc", register, pki) as port:

        async def ask(workload="identity-svc", **fields):
            async with secure_channel("group-svc", client_tls(workload, pki), host="127.0.0.1", port=port) as channel:
                stub = group_pb2_grpc.GroupServiceStub(channel)
                return await stub.GetRegistrationRules(pb.GetRegistrationRulesRequest(**fields))

        reply = await ask(region="IN", organization_ids=["o1"])
        assert reply.rules == pb.RuleSet(registration_minimum_age=21, registration_maximum_age=40, join_minimum_age=30)
        assert reply.rules_revision > 1
        assert (await ask(region="IN")).rules == pb.RuleSet(registration_minimum_age=18, join_minimum_age=18)
        for fields, reason in (({"organization_ids": ["o1"]}, "REGION_UNKNOWN"),
                               ({"region": "IN", "workload": "api-gateway"}, "PEER_NOT_AUTHORIZED")):
            with pytest.raises(grpc.aio.AioRpcError) as info:
                await ask(**fields)
            assert error_reason(info.value) == reason


async def test_group_decisions_use_the_published_rules(db_session):
    """The rules that Authorize, creation and joining read: global, region and the group's organization."""
    stored = StoredRules()
    seed = await stored.effective(db_session, "IN", None)
    assert (seed.join_ages, seed.revision) == ((18, None), 1)
    await publish(db_session, "ORGANIZATION", "o1", join_minimum_age=30, join_maximum_age=40, calls_enabled=False)
    inside, outside = await stored.effective(db_session, "IN", "o1"), await stored.effective(db_session, "IN", None)
    assert inside.join_ages == (30, 40) and not inside.rules.calls_enabled and inside.revision > 1
    assert outside == seed


async def test_rules_of_many_groups_take_one_query(db_session):
    """AuthorizeSessions asks about up to 500 groups. A query per organization would exceed its one-second timeout."""
    ages = {f"o{n}": 18 + n % 5 for n in range(500)}
    revisions = [RuleRevision(revision_id=uuid.uuid4(), scope="ORGANIZATION", scope_id=o, reason="test", join_minimum_age=age)
                 for o, age in ages.items()]
    db_session.add_all(revisions)
    await db_session.flush()
    db_session.add_all(ActiveRules(scope=r.scope, scope_id=r.scope_id, revision_id=r.revision_id) for r in revisions)
    await db_session.flush()
    statements = []
    engine = db_session.bind.sync_engine if hasattr(db_session.bind, "sync_engine") else db_session.bind.sync_connection
    event.listen(engine, "before_cursor_execute", lambda *args: statements.append(args[2]))
    found = await StoredRules().effective_many(db_session, [("IN", o) for o in ages] + [("IN", None)])
    assert len(statements) == 1
    assert {o: found["IN", o].join_ages[0] for o in ages} == ages, "each group gets the rules of its own organization"
    assert found["IN", None].join_ages == (18, None) and found["IN", None].revision == 1


# --- CU-058: storing revisions ---

async def test_every_scope_keeps_its_whole_history(db_session):
    author = uuid.uuid4()
    for scope, scope_id, region in (("REGION", "IN", None), ("ORGANIZATION", "o-history", "IN")):
        added = [await rule_store.add(db_session, scope, scope_id, {"group_maximum_size": size}, reason=f"r{size}",
                                      author_account_id=author, region=region) for size in (5, 6, 7)]
        assert [r.revision for r in added] == sorted(r.revision for r in added)
        assert await rule_store.current(db_session, scope, scope_id) is added[-1]
        newest = await rule_store.history(db_session, scope, scope_id, None, 2)
        assert newest == [added[2], added[1]]
        assert await rule_store.history(db_session, scope, scope_id, newest[-1].revision_id, 1) == [added[0]]
        assert [(r.reason, r.author_account_id, r.group_maximum_size) for r in added] == [(f"r{n}", author, n) for n in (5, 6, 7)]
    regions = {r.scope_id: region for r, region in await rule_store.published(db_session)}
    assert (regions["IN"], regions["o-history"], regions[""]) == (None, "IN", None)


def test_a_message_survives_storage():
    rules = pb.RuleSet(join_minimum_age=21, calls_enabled=False, accepted_image_types=["IMAGE_TYPE_PNG", "IMAGE_TYPE_JPEG"],
                       group_storage_bytes=2**40)
    values = rule_store.from_message(rules)
    assert values == {"join_minimum_age": 21, "calls_enabled": False, "accepted_image_types": ["JPEG", "PNG"],
                      "group_storage_bytes": 2**40}
    assert rule_store.from_message(rule_store.combine([values])) == values


async def test_history_cannot_be_emptied(db_session):
    with pytest.raises(DBAPIError, match="immutable|permission denied"):
        async with db_session.begin_nested():
            await db_session.execute(text("TRUNCATE group_svc.rule_revisions CASCADE"))
