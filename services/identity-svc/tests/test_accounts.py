"""CU-021, CU-024, CU-027, CU-028, CU-030: accounts over real mTLS and a real database."""
from __future__ import annotations

import asyncio
import dataclasses
import datetime as dt
import time
import uuid

import pytest
from conftest import access_token
from sqlalchemy import event, select, update
from sqlalchemy.exc import IntegrityError

from circleup.common.v1 import audit_pb2
from circleup.group.v1 import group_pb2
from circleup.identity.v1 import identity_pb2 as pb
from circleup.notification.v1 import notification_pb2_grpc
from circleup_grpc import secure_channel
from circleup_grpc.principal import PrincipalVerifier
from circleup_grpc.testing import client_tls, serve, signed_actor
from identity_svc.models import Account, Contact
from identity_svc.runtime import GrpcMessages

EMAIL = pb.CONTACT_KIND_EMAIL
UNKNOWN = str(uuid.UUID(int=0))


def years_ago(day: dt.date, years: int, days: int = 0) -> str:
    return (day.replace(year=day.year - years) + dt.timedelta(days=days)).isoformat()


async def invited(world, email="ann@example.com", region="IN"):
    """An organization with one administrator, and a token for ``email``."""
    admin = await world.account("Admin")
    organization = await world.organization(admins=[admin], region=region)
    await world.call("CreateOrganizationInvitation", admin, organization_id=organization, kind=EMAIL, address=email)
    return organization, world.messages.sent[-1][2]["token"]


def newcomer(world, *contacts, subject="new"):
    return signed_actor(world.pki, "", subject, contacts or ("email:Ann@Example.com",))


async def test_sign_in_register_and_use_the_account(world):
    """The whole path, with every principal signed by the service itself."""
    organization, token = await invited(world)
    world.cognito.users["s-ann"] = {"email": "ann@example.com", "email_verified": "true"}
    first = await world.call("ResolvePrincipal", access_token=access_token("s-ann"))
    assert (first.principal.subject, first.principal.account_id) == ("s-ann", "")
    verifier = PrincipalVerifier(client_tls("group-svc", world.pki).ca)
    created = (await world.call("RegisterAccount", verifier.verify(first.signed_principal), display_name=" Ann ",
                                date_of_birth="1990-01-01", organization_invitation_token=token)).account
    assert created.display_name == "Ann" and created.status == pb.ACCOUNT_STATUS_ACTIVE
    assert created.age_assurance == pb.AGE_ASSURANCE_SELF_DECLARED and created.platform_role == pb.PLATFORM_ROLE_NONE
    assert [(c.address, c.verified) for c in created.contacts] == [("ann@example.com", True)]
    assert [(o.organization_id, o.role, o.region) for o in created.organizations] == [
        (organization, pb.ORGANIZATION_ROLE_MEMBER, "IN")]
    assert uuid.UUID(created.account_id) and "1990" not in str(created)
    assert world.group.asked == [("IN", organization)]

    second = await world.call("ResolvePrincipal", access_token=access_token("s-ann"))
    actor = verifier.verify(second.signed_principal)
    assert actor.account_id == second.principal.account_id == created.account_id and not actor.verified_contacts
    assert (await world.call("GetMyAccount", actor)).account == created
    assert await world.refused("RegisterAccount", actor, display_name="Ann", date_of_birth="1990-01-01",
                               organization_invitation_token=token) == "ALREADY_EXISTS"


@pytest.mark.parametrize(("years", "days", "minimum", "maximum", "allowed"), [
    (18, 0, 18, None, True), (18, 1, 18, None, False), (18, 1, 16, None, False), (18, 1, None, None, False),
    (21, 1, 21, None, False), (21, 0, 21, None, True), (31, 1, 18, 30, True), (31, 0, 18, 30, False), (30, 0, 40, 30, False)])
async def test_age_is_checked_on_the_server(world, years, days, minimum, maximum, allowed):
    _, token = await invited(world)
    world.group.rules = group_pb2.RuleSet(registration_minimum_age=minimum, registration_maximum_age=maximum)
    fields = {"display_name": "Ann", "date_of_birth": years_ago(world.now.date(), years, days),
              "organization_invitation_token": token}
    if allowed:
        assert (await world.call("RegisterAccount", newcomer(world), **fields)).account.account_id
        return
    assert await world.refused("RegisterAccount", newcomer(world), **fields) == "AGE_NOT_ELIGIBLE"
    world.group.rules = group_pb2.RuleSet()
    fields["date_of_birth"] = "1990-01-01"
    await world.call("RegisterAccount", newcomer(world), **fields)  # the refusal did not use up the invitation


async def test_registration_needs_the_invited_verified_address(world):
    _, token = await invited(world)
    fields = {"display_name": "Ann", "date_of_birth": "1990-01-01", "organization_invitation_token": token}
    assert await world.refused("RegisterAccount", newcomer(world, "email:eve@example.com"), **fields) == "CONTACT_NOT_VERIFIED"
    assert await world.refused("RegisterAccount", signed_actor(world.pki, "", "x"), **fields) == "CONTACT_NOT_VERIFIED"
    assert await world.refused("RegisterAccount", newcomer(world), **{**fields, "organization_invitation_token": "nope"}
                               ) == "INVITATION_INVALID"
    assert await world.refused("RegisterAccount", newcomer(world), **{**fields, "display_name": " "}) == "INVALID_ARGUMENT"
    world.group.down = True
    assert await world.refused("RegisterAccount", newcomer(world), **fields) == "UNAVAILABLE"
    world.group.down = False
    world.now += world.settings.invitation_lifetime
    assert await world.refused("RegisterAccount", newcomer(world), **fields) == "INVITATION_EXPIRED"


async def test_anybody_with_a_verified_address_registers_without_an_organization(world):
    fields = {"display_name": "Ann", "date_of_birth": "1990-01-01"}
    assert await world.refused("RegisterAccount", signed_actor(world.pki, "", "x"), **fields) == "CONTACT_NOT_VERIFIED"
    ann = newcomer(world, "phone:+919876543210", "email:Ann@Example.com")
    created = (await world.call("RegisterAccount", ann, **fields)).account
    assert sorted((c.address, c.verified) for c in created.contacts) == [("+919876543210", True), ("ann@example.com", True)]
    assert created.status == pb.ACCOUNT_STATUS_ACTIVE and not created.organizations
    assert world.group.asked == [("IN", None)]
    async with world.sessions() as session:
        assert await session.scalar(select(Account.region).where(Account.id == uuid.UUID(created.account_id))) == "IN"


async def test_an_open_registration_checks_the_age_and_a_taken_address(world):
    fields = {"display_name": "Ann", "date_of_birth": "1990-01-01"}
    young = {**fields, "date_of_birth": years_ago(world.now.date(), 18, 1)}
    assert await world.refused("RegisterAccount", newcomer(world), **young) == "AGE_NOT_ELIGIBLE"
    world.group.down = True
    assert await world.refused("RegisterAccount", newcomer(world), **fields) == "UNAVAILABLE"
    world.group.down = False
    results = await asyncio.gather(*(world.call("RegisterAccount", newcomer(world, subject=s), **fields) for s in "ab"),
                                   return_exceptions=True)
    assert sum(isinstance(r, pb.RegisterAccountResponse) for r in results) == 1, results
    assert await world.refused("RegisterAccount", newcomer(world, subject="c"), **fields) == "ALREADY_EXISTS"


async def test_an_invitation_registers_one_account_even_at_the_same_moment(world):
    _, token = await invited(world)
    fields = {"display_name": "Ann", "date_of_birth": "1990-01-01", "organization_invitation_token": token}
    results = await asyncio.gather(*(world.call("RegisterAccount", newcomer(world, subject=s), **fields) for s in "ab"),
                                   return_exceptions=True)
    assert sum(isinstance(r, pb.RegisterAccountResponse) for r in results) == 1, results


async def test_one_verified_address_belongs_to_one_account(world):
    await world.account(email="ann@example.com")
    _, token = await invited(world)
    assert await world.refused("RegisterAccount", newcomer(world), display_name="Ann", date_of_birth="1990-01-01",
                               organization_invitation_token=token) == "ALREADY_EXISTS"
    with pytest.raises(IntegrityError):
        await world.account(email="ann@example.com")


@pytest.mark.parametrize("status", ["SUSPENDED", "DELETED"])
async def test_inactive_accounts_get_no_signed_principal(world, status):
    account = await world.account(status=status, subject="s1")
    reply = await world.call("ResolvePrincipal", access_token=access_token("s1"))
    assert reply.principal.status == pb.AccountStatus.Value(f"ACCOUNT_STATUS_{status}") and not reply.signed_principal
    # A principal signed just before the suspension is still inside its 60 seconds.
    assert await world.refused("GetMyAccount", account) == "ACCOUNT_NOT_ACTIVE"
    assert await world.refused("UpdateMyProfile", account, display_name="X") == "ACCOUNT_NOT_ACTIVE"
    assert await world.refused("ListOrganizations", account) == "ACCOUNT_NOT_ACTIVE"


async def test_expired_and_foreign_tokens_are_refused(world):
    await world.account(subject="s1")
    for token in (access_token("s1", exp=int(time.time()) - 60), access_token("s1", client_id="other"), "x"):
        assert await world.refused("ResolvePrincipal", access_token=token) == "UNAUTHENTICATED"


async def test_sign_out_everywhere(world):
    account = await world.account(subject="s1")
    old = access_token("s1", auth_time=int(world.now.timestamp()) - 10)
    await world.call("ResolvePrincipal", access_token=old)
    await world.call("RevokeMySessions", account)
    assert await world.refused("ResolvePrincipal", access_token=old) == "UNAUTHENTICATED"
    # A refreshed token keeps the time of the original sign-in.
    refreshed = access_token("s1", auth_time=int(world.now.timestamp()) - 10, iat=int(time.time()))
    assert await world.refused("ResolvePrincipal", access_token=refreshed) == "UNAUTHENTICATED"
    await world.call("ResolvePrincipal", access_token=access_token("s1", auth_time=int(world.now.timestamp()) + 1))
    facts = await world.call("CheckEligibility", workload="group-svc", account_id=account)
    assert facts.sessions_valid_after.ToDatetime(dt.timezone.utc) == world.now


async def test_principals_and_eligibility_read_committed_state(world):
    account = await world.account(subject="s1", email="ann@example.com")
    organization = await world.organization(admins=[account])

    async def seen():
        principal = (await world.call("ResolvePrincipal", access_token=access_token("s1"))).principal
        facts = await world.call("CheckEligibility", workload="group-svc", account_id=account)
        assert (principal.status, principal.platform_role, list(principal.organizations)) == (
            facts.status, facts.platform_role, list(facts.organizations))
        return facts

    before = await seen()
    assert before.status == pb.ACCOUNT_STATUS_ACTIVE and before.contact_verified and before.region == "IN"
    assert [(o.organization_id, o.role) for o in before.organizations] == [(organization, pb.ORGANIZATION_ROLE_ADMIN)]
    async with world.sessions.begin() as session:
        await session.execute(update(Account).values(status="SUSPENDED", platform_admin=True))
        await session.execute(update(Contact).values(verified_time=None))
    after = await seen()
    assert (after.status, after.platform_role, after.contact_verified) == (
        pb.ACCOUNT_STATUS_SUSPENDED, pb.PLATFORM_ROLE_ADMIN, False)


async def test_eligibility_answers_without_revealing_the_age(world):
    today = world.now.date()
    account = await world.account(born=dt.date.fromisoformat(years_ago(today, 18)))

    async def eligible(**fields):
        return (await world.call("CheckEligibility", workload="group-svc", account_id=account, **fields)).age_eligible

    assert await eligible(minimum_age=18) and await eligible(maximum_age=18) and await eligible()
    assert not await eligible(minimum_age=19) and not await eligible(maximum_age=17)
    for unknown in (UNKNOWN, "x", ""):
        assert await world.call("CheckEligibility", workload="group-svc", account_id=unknown) == pb.CheckEligibilityResponse()


async def test_batch_of_500_is_fast_and_in_order(world):
    async with world.sessions.begin() as session:
        accounts = [Account(subject=f"b{i}", display_name=f"B{i}", date_of_birth=dt.date(1990, 1, 1), region="IN",
                            sessions_valid_after=world.now if i % 2 else None) for i in range(500)]
        session.add_all(accounts)
    keys = [str(a.id) for a in accounts]
    await world.organization(members=keys)
    checks = [pb.CheckEligibilityRequest(account_id=k, minimum_age=18 if i % 3 else 99) for i, k in enumerate(keys)]
    checks[7].account_id = UNKNOWN
    await world.call("CheckEligibilityBatch", checks=checks[:1])
    statements: list[str] = []
    engine = world.sessions.kw["bind"].sync_engine
    event.listen(engine, "before_cursor_execute", lambda *args: statements.append(args[2]))
    elapsed, processor = [], time.process_time()
    for _ in range(5):
        started = time.perf_counter()
        # The callers' own limit (CU-028). An answer that takes longer fails here, as it would for them.
        reply = await (await world.stub("group-svc")).CheckEligibilityBatch(
            pb.CheckEligibilityBatchRequest(checks=checks), timeout=1.0)
        elapsed.append(round(time.perf_counter() - started, 3))
    results = reply.results
    # Processor time only helps to explain a slow answer. It leaves out the database and all waiting.
    print("CheckEligibilityBatch, 500 accounts, seconds:", elapsed, "processor:", round((time.process_time() - processor) / 5, 3))
    assert sorted(elapsed)[2] < 0.5, "half of the callers' limit"
    assert len(statements) == 3 * 5, "the number of queries does not grow with the batch"
    assert len(results) == 500 and results[7] == pb.CheckEligibilityResponse()
    for i, result in enumerate(results):
        if i != 7:
            assert result.age_eligible == bool(i % 3) and result.HasField("sessions_valid_after") == bool(i % 2)
            assert len(result.organizations) == 1
    assert await world.refused("CheckEligibilityBatch", checks=checks + checks[:1]) == "INVALID_ARGUMENT"


async def test_profiles_of_strangers_are_left_out(world):
    me, friend, stranger = await world.account("Me"), await world.account("Friend"), await world.account("Stranger")
    world.group.visible[me] = {friend}
    ids = [me, friend, stranger, UNKNOWN, "x"]
    profiles = (await world.call("BatchGetProfiles", me, account_ids=ids)).profiles
    assert {p.display_name for p in profiles} == {"Me", "Friend"}
    assert world.group.asked == [(me, tuple(sorted([friend, stranger, UNKNOWN])))]
    world.group.visible[me] = {friend, stranger}
    assert len((await world.call("BatchGetProfiles", me, account_ids=[friend])).profiles) == 1, "only what was asked for"
    world.group.down = True
    assert await world.refused("BatchGetProfiles", me, account_ids=[me, friend]) == "UNAVAILABLE"
    assert len((await world.call("BatchGetProfiles", me, account_ids=[me])).profiles) == 1
    assert await world.refused("BatchGetProfiles", me, account_ids=[me] * 101) == "INVALID_ARGUMENT"


async def test_names_for_services_have_no_avatar(world):
    account = await world.account("Ann")
    await world.call("UpdateMyProfile", account, avatar_url="https://cdn.example.com/a.png")
    gone = await world.account("Gone", status="DELETED")
    for workload in ("expense-svc", "group-svc", "notification-svc"):
        reply = await world.call("GetProfilesForService", workload=workload, account_ids=[account, gone, "x"])
        assert [(p.account_id, p.display_name, p.avatar_url) for p in reply.profiles] == [(account, "Ann", "")]


async def test_delivery_contacts_are_verified_and_active(world):
    active = await world.account(email="a@example.com")
    suspended = await world.account(email="s@example.com", status="SUSPENDED")
    await world.call("StartContactVerification", active, kind=EMAIL, address="later@example.com")
    reply = await world.call("GetDeliveryContacts", workload="notification-svc", account_ids=[active, suspended])
    assert [(c.account_id, c.address) for c in reply.contacts] == [(active, "a@example.com")]


async def test_profile_update(world):
    account = await world.account("Ann")
    updated = (await world.call("UpdateMyProfile", account, display_name="Anna")).account
    assert (updated.display_name, updated.avatar_url) == ("Anna", "")
    updated = (await world.call("UpdateMyProfile", account, avatar_url="https://cdn.example.com/a.png")).account
    assert updated.display_name == "Anna"
    for bad in ({"display_name": ""}, {"avatar_url": "javascript:alert(1)"}, {"avatar_url": "http://x.example/a"}):
        assert await world.refused("UpdateMyProfile", account, **bad) == "INVALID_ARGUMENT"
    assert not (await world.call("UpdateMyProfile", account, avatar_url="")).account.avatar_url


async def test_contact_verification(world):
    account = await world.account()
    started = await world.call("StartContactVerification", account, kind=EMAIL, address="New@Example.com")
    assert started.contact.address == "new@example.com" and not started.contact.verified
    _, address, data = world.messages.sent[-1]
    key = started.contact.contact_id
    assert address == "new@example.com" and len(data["code"]) == 6
    wrong = "000000" if data["code"] != "000000" else "111111"
    assert await world.refused("ConfirmContactVerification", account, contact_id=key, code=wrong) == "CONTACT_NOT_VERIFIED"
    other = await world.account()
    assert await world.refused("ConfirmContactVerification", other, contact_id=key, code=data["code"]) == "NOT_FOUND"
    assert await world.refused("StartContactVerification", account, kind=EMAIL, address="new@example.com") == "RESOURCE_EXHAUSTED"
    assert (await world.call("ConfirmContactVerification", account, contact_id=key, code=data["code"])).contact.verified
    assert await world.refused("StartContactVerification", account, kind=EMAIL, address="new@example.com") == "ALREADY_EXISTS"


async def test_codes_expire_and_cannot_be_guessed(world):
    account = await world.account()
    key = (await world.call("StartContactVerification", account, kind=EMAIL, address="new@example.com")).contact.contact_id
    code = world.messages.sent[-1][2]["code"]
    wrong = "000000" if code != "000000" else "111111"
    for _ in range(5):
        assert await world.refused("ConfirmContactVerification", account, contact_id=key, code=wrong) == "CONTACT_NOT_VERIFIED"
    assert await world.refused("ConfirmContactVerification", account, contact_id=key, code=code) == "CONTACT_NOT_VERIFIED"
    world.now += dt.timedelta(minutes=2)
    await world.call("StartContactVerification", account, kind=EMAIL, address="new@example.com")
    code = world.messages.sent[-1][2]["code"]
    world.now += world.settings.code_lifetime
    assert await world.refused("ConfirmContactVerification", account, contact_id=key, code=code) == "CONTACT_NOT_VERIFIED"


async def test_a_taken_address_is_only_revealed_to_its_reader(world):
    await world.account(email="taken@example.com")
    account = await world.account()
    key = (await world.call("StartContactVerification", account, kind=EMAIL, address="taken@example.com")).contact.contact_id
    code = world.messages.sent[-1][2]["code"]
    assert await world.refused("ConfirmContactVerification", account, contact_id=key, code=code) == "ALREADY_EXISTS"


async def test_hanging_notification_is_reported_before_the_caller_gives_up(world):
    """The real client against a Notification service that takes the call and never answers."""
    account, called = await world.account(), asyncio.Event()

    class Hanging(notification_pb2_grpc.NotificationServiceServicer):
        async def SendDirectMessage(self, request, context):
            called.set()
            await asyncio.sleep(60)

    register = [lambda s: notification_pb2_grpc.add_NotificationServiceServicer_to_server(Hanging(), s)]
    async with (serve("notification-svc", register, world.pki) as port,
                secure_channel("notification-svc", client_tls("identity-svc", world.pki), host="127.0.0.1",
                               port=port) as channel):
        world.handler.runtime = dataclasses.replace(world.handler.runtime, messages=GrpcMessages(channel))
        refused = await world.refused("StartContactVerification", account, kind=EMAIL, address="n@example.com")
    assert called.is_set() and refused == "UNAVAILABLE"  # not DEADLINE_EXCEEDED
    assert not (await world.call("GetMyAccount", account)).account.contacts


async def test_unsent_messages_leave_nothing_behind(world):
    account = await world.account()
    world.messages.down = True
    assert await world.refused("StartContactVerification", account, kind=EMAIL, address="n@example.com") == "UNAVAILABLE"
    assert not (await world.call("GetMyAccount", account)).account.contacts
    world.messages.down = False
    for i in range(5):
        await world.call("StartContactVerification", account, kind=EMAIL, address=f"n{i}@example.com")
    assert await world.refused("StartContactVerification", account, kind=EMAIL, address="n9@example.com") == "RESOURCE_EXHAUSTED"


async def test_suspend_and_reinstate_are_audited_once(world):
    admin, target = await world.account(platform_admin=True), await world.account(subject="s1")
    organization = await world.organization(members=[target])
    assert await world.refused("SuspendAccount", admin, account_id=target, reason=" ") == "INVALID_ARGUMENT"
    assert await world.refused("SuspendAccount", admin, account_id=admin, reason="x") == "INVALID_ARGUMENT"
    assert await world.refused("SuspendAccount", admin, account_id=UNKNOWN, reason="x") == "NOT_FOUND"
    for _ in range(2):
        reply = await world.call("SuspendAccount", admin, account_id=target, reason="Harassment")
        assert reply.account.status == pb.ACCOUNT_STATUS_SUSPENDED
    assert not (await world.call("ResolvePrincipal", access_token=access_token("s1"))).signed_principal
    reply = await world.call("ReinstateAccount", admin, account_id=target, reason="Appeal")
    assert reply.account.status == pb.ACCOUNT_STATUS_ACTIVE
    audits = await world.audits()
    assert [(a.operation, a.actor_account_id, a.target_id, a.reason, list(a.organization_ids)) for a in audits] == [
        (audit_pb2.AUDIT_OPERATION_ACCOUNT_SUSPENDED, admin, target, "Harassment", [organization]),
        (audit_pb2.AUDIT_OPERATION_ACCOUNT_REINSTATED, admin, target, "Appeal", [organization])]


async def test_a_change_whose_audit_cannot_be_stored_does_not_happen(world, monkeypatch):
    from identity_svc.models import messaging

    async def broken(*_):
        raise RuntimeError

    admin, target = await world.account(platform_admin=True), await world.account()
    monkeypatch.setattr(messaging, "publish", broken)
    assert await world.refused("SuspendAccount", admin, account_id=target, reason="x") == "INTERNAL"
    async with world.sessions() as session:
        assert await session.scalar(select(Account.status).where(Account.id == uuid.UUID(target))) == "ACTIVE"
