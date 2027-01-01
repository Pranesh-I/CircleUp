"""Who receives what, over which channel, and what happens when that fails (CU-092 to CU-094, CU-107)."""
from __future__ import annotations

import datetime as dt
import logging
import uuid

import pytest
from conftest import soon
from sqlalchemy import select, update

from circleup.identity.v1 import identity_pb2 as i
from circleup.notification.v1 import notification_pb2 as m
from circleup_grpc import ConfigurationError
from notification_svc import peers, texts, work
from notification_svc.app import web_origin
from notification_svc.models import Delivery, Device, DirectMessage, Notification
from notification_svc.providers import DeliveryFailure, PermanentFailure, TemporaryFailure, UnknownAddress

HOUR = dt.timedelta(hours=1)


async def expire(world, account_id: str) -> None:
    async with world.sessions.begin() as session:
        await session.execute(update(Notification).where(Notification.account_id == account_id).values(
            expire_time=dt.datetime.now(dt.timezone.utc)))


# --- Recipients -----------------------------------------------------------------------------------------


async def test_by_default_only_push_and_the_list(world):
    account = world.new_account()
    _, token = await world.register(account)
    await world.notify(account, data={"event_id": "e1"}, expire_time=soon())
    await world.run_jobs()
    (sent,) = world.push.to(token)
    assert (sent.title, sent.body) == texts.NOTICES["EVENT_REMINDER"] and sent.platform == "ANDROID" and sent.expire_time
    (listed,) = await world.listed(account)
    assert sent.data == {"event_id": "e1", "notification_id": listed.notification_id, "kind": "EVENT_REMINDER"}
    assert (listed.title, listed.body, listed.read, dict(listed.data)) == (sent.title, sent.body, False, {"event_id": "e1"})
    assert not world.email.attempts and not world.sms.attempts


async def test_email_and_sms_go_to_the_oldest_verified_address(world):
    account = world.new_account()
    world.identity.contacts[account] = [
        (i.CONTACT_KIND_PHONE, "+911111111111"), (i.CONTACT_KIND_EMAIL, "old@example.com"),
        (i.CONTACT_KIND_EMAIL, "new@example.com")]
    await world.prefer(account, push=False, email=True, sms=True)
    await world.register(account)
    await world.notify(account)
    await world.run_jobs()
    assert [s.address for s in world.email.sent] == ["old@example.com"]
    assert [s.address for s in world.sms.sent] == ["+911111111111"]
    assert not world.push.attempts


WORDS = {"group_name": "Weekend\n trip", "author_name": "Asha", "text": "Where are\nyou?"}


async def announce(world, *accounts, **words) -> None:
    await world.notify(*accounts, kind=m.NOTIFICATION_KIND_CHAT_MESSAGE, data={"group_id": "g1", **WORDS, **words})


async def test_a_push_message_shows_who_wrote_what_and_nothing_of_it_is_kept(world, caplog):
    account = world.new_account()
    tokens = [(await world.register(account))[1] for _ in range(2)]
    world.push.failures = [TemporaryFailure("DOWN")]
    with caplog.at_level(logging.DEBUG):
        await announce(world, account)
        await world.run_jobs()
        assert (await world.notification(account)).preview == WORDS, "one phone still waits for it"
        await world.later(HOUR)
    for token in tokens:
        (sent,) = world.push.to(token)
        assert (sent.title, sent.body) == ("Weekend trip", "Asha: Where are you?")
        assert not set(WORDS) & set(sent.data)
    assert (await world.notification(account)).preview is None
    (listed,) = await world.listed(account)
    assert (listed.title, listed.body) == texts.NOTICES["CHAT_MESSAGE"] and dict(listed.data) == {"group_id": "g1"}
    assert "Asha" not in caplog.text and "Where" not in caplog.text


async def test_whoever_hides_previews_gets_only_the_kind_of_news(world):
    account = world.new_account()
    _, token = await world.register(account)
    await announce(world, account)
    await world.prefer(account, hide=True)  # counts at the moment of sending
    await world.run_jobs()
    (sent,) = world.push.to(token)
    assert (sent.title, sent.body) == texts.NOTICES["CHAT_MESSAGE"]
    assert (await world.notification(account)).preview is None


async def test_words_are_not_kept_for_somebody_without_a_phone(world):
    account = world.new_account()
    await announce(world, account)
    await world.run_jobs()
    assert (await world.notification(account)).preview is None


def test_a_push_message_without_all_its_words():
    assert texts.push("CHAT_MESSAGE", {**WORDS, "author_name": ""}) == ("Weekend trip", "Where are you?")
    for preview in ({**WORDS, "group_name": " "}, None):
        assert texts.push("CHAT_MESSAGE", preview) == texts.NOTICES["CHAT_MESSAGE"]
    assert texts.push("INCOMING_CALL", None) == texts.NOTICES["INCOMING_CALL"]


async def test_new_chat_messages_never_go_out_as_email_or_sms(world):
    account = world.new_account()
    _, token = await world.register(account)
    await world.prefer(account, email=True, sms=True)
    await world.notify(account, kind=m.NOTIFICATION_KIND_CHAT_MESSAGE, data={"group_id": "g1"})
    await world.run_jobs()
    assert [s.title for s in world.push.to(token)] == ["New message"] and len(await world.listed(account)) == 1
    assert not world.email.attempts and not world.sms.attempts


async def test_without_a_verified_address_nothing_is_sent(world):
    account = world.new_account()
    world.identity.contacts[account] = []
    await world.prefer(account, email=True)
    await world.notify(account)
    await world.run_jobs()
    delivery = (await world.deliveries(account))["EMAIL"]
    assert (delivery.state, delivery.error) == ("SKIPPED", "NO_VERIFIED_ADDRESS") and not world.email.attempts


async def test_a_muted_kind_is_shown_in_the_app_only(world):
    account = world.new_account()
    await world.register(account)
    await world.prefer(account, email=True, sms=True, muted=[m.NOTIFICATION_KIND_EVENT_REMINDER])
    await world.notify(account)
    await world.run_jobs()
    assert len(await world.listed(account)) == 1 and await world.deliveries(account) == {}
    await world.notify(account, kind=m.NOTIFICATION_KIND_EVENT_CHANGED)
    await world.run_jobs()
    assert len(world.push.sent) == len(world.email.sent) == len(world.sms.sent) == 1


async def test_a_muted_group_is_silent_and_another_one_is_not(world):
    noisy, family = str(uuid.uuid4()), str(uuid.uuid4())
    account = world.new_account(noisy, family)
    _, token = await world.register(account)
    await world.prefer(account, email=True)
    await world.mute(account, noisy)
    for group_id in (noisy, family):
        await world.notify(account, kind=m.NOTIFICATION_KIND_CHAT_MESSAGE, group_id=group_id, data={"group_id": group_id})
        await world.notify(account, kind=m.NOTIFICATION_KIND_EVENT_CHANGED, group_id=group_id, data={"group_id": group_id})
    await world.run_jobs()
    assert [sent.data["group_id"] for sent in world.push.to(token)] == [family, family] and len(world.email.sent) == 1
    assert len(await world.listed(account)) == 4, "the list in the app has everything"


async def test_a_call_of_a_muted_group_rings_nowhere_but_its_end_is_told(world):
    group_id = str(uuid.uuid4())
    account, other = world.new_account(group_id), world.new_account(group_id)
    _, token = await world.register(account)
    await world.mute(account, group_id)
    await world.notify(account, other, kind=m.NOTIFICATION_KIND_INCOMING_CALL, group_id=group_id, expire_time=soon(30))
    await world.run_jobs()
    assert not world.push.to(token) and not await world.listed(account), "an open app would ring for what is listed"
    assert (await world.notification(account)).state == "SKIPPED" and len(await world.listed(other)) == 1
    # It may have begun to ring before the group was muted.
    await world.notify(account, kind=m.NOTIFICATION_KIND_CALL_ENDED, group_id=group_id, expire_time=soon(30))
    await world.run_jobs()
    assert [sent.data["kind"] for sent in world.push.to(token)] == ["CALL_ENDED"]


async def test_muting_counts_for_what_is_already_on_its_way(world):
    group_id = str(uuid.uuid4())
    account = world.new_account(group_id)
    await world.register(account)
    world.push.failures = [TemporaryFailure("TIMEOUT")]
    await world.notify(account, group_id=group_id)
    await world.run_jobs()
    await world.mute(account, group_id)
    await world.later(dt.timedelta(minutes=1))
    delivery = (await world.deliveries(account))["PUSH"]
    assert (delivery.state, delivery.error) == ("SKIPPED", "SWITCHED_OFF") and not world.push.sent


async def owe(world, **names) -> tuple[str, str]:
    """A payment reminder that waits to be sent: who gets it, and their push token."""
    group_id, creditor = str(uuid.uuid4()), str(uuid.uuid4())
    account = world.new_account(group_id)
    _, token = await world.register(account)
    world.group.names[group_id] = names.get("group", "Goa\n trip")
    world.identity.names.update({creditor: names.get("creditor", "Asha"), account: names.get("debtor", "Ravi")})
    await world.notify(account, kind=m.NOTIFICATION_KIND_SETTLEMENT_CHANGED, group_id=group_id,
                       data={"group_id": group_id, "creditor_id": creditor, "amount": "₹500"})
    return account, token


async def test_a_payment_reminder_is_friendly_on_the_phone_and_general_in_the_list(world, caplog):
    with caplog.at_level(logging.DEBUG):
        account, token = await owe(world)
        await world.run_jobs()
    (sent,), (listed,) = world.push.to(token), await world.listed(account)
    assert (sent.title, sent.body) == ("Asha", "Hey Ravi, ₹500 is pending in Goa trip 😄")
    assert set(sent.data) == {"group_id", "notification_id", "kind"}
    assert set(listed.data) == {"group_id"} and (listed.title, listed.body) == texts.NOTICES["SETTLEMENT_CHANGED"]
    assert (await world.notification(account)).preview is None
    assert "Asha" not in caplog.text and "500" not in caplog.text


async def test_a_payment_reminder_without_names(world):
    account, token = await owe(world)
    await world.prefer(account, hide=True)
    _, second = await owe(world, creditor="")
    _, third = await owe(world, debtor="", group="")
    await world.run_jobs()
    general = texts.NOTICES["SETTLEMENT_CHANGED"]
    found = [(sent.title, sent.body) for token in (token, second, third) for sent in world.push.to(token)]
    assert found == [general, general, ("Asha", "₹500 is pending 😄")]


async def test_a_ringing_call_is_not_sent_by_email_or_sms(world):
    account = world.new_account()
    await world.register(account)
    await world.prefer(account, email=True, sms=True)
    await world.notify(account, kind=m.NOTIFICATION_KIND_INCOMING_CALL, expire_time=soon(30))
    await world.run_jobs()
    assert set(await world.deliveries(account)) == {"PUSH"}


async def ring(world) -> tuple[str, str, str]:
    """A call that waits to be sent: who is rung, their push token, and the group."""
    group_id, caller = str(uuid.uuid4()), str(uuid.uuid4())
    account = world.new_account(group_id)
    _, token = await world.register(account)
    world.group.names[group_id], world.identity.names[caller] = "Weekend\n trip", "Asha"
    await world.notify(account, kind=m.NOTIFICATION_KIND_INCOMING_CALL, group_id=group_id,
                       data={"call_id": "c1", "caller_id": caller}, expire_time=soon(30))
    return account, token, group_id


async def test_a_ringing_call_names_the_group_and_the_caller(world, caplog):
    with caplog.at_level(logging.DEBUG):
        account, token, _ = await ring(world)
        await world.run_jobs()
    (sent,) = world.push.to(token)
    (listed,) = await world.listed(account)
    assert sent.data == {"call_id": "c1", "notification_id": listed.notification_id, "kind": "INCOMING_CALL",
                         "group_name": "Weekend trip", "caller_name": "Asha"}
    assert dict(listed.data) == {"call_id": "c1"} and (listed.title, listed.body) == texts.NOTICES["INCOMING_CALL"]
    assert (await world.notification(account)).preview is None
    assert "Asha" not in caplog.text and "Weekend" not in caplog.text


async def test_whoever_hides_names_is_rung_without_them(world):
    account, token, _ = await ring(world)
    await world.prefer(account, hide=True)
    await world.run_jobs()
    (sent,) = world.push.to(token)
    assert set(sent.data) == {"call_id", "notification_id", "kind"}
    assert not world.group.asked_names and not world.identity.asked_names


async def test_a_phone_rings_without_the_names_that_are_not_known_in_time(world, monkeypatch):
    monkeypatch.setattr(peers, "NAME_TIMEOUT", 0.3)
    _, token, _ = await ring(world)
    world.identity.down, world.group.slow = True, 5
    await world.run_jobs()
    (sent,) = world.push.to(token)
    assert set(sent.data) == {"call_id", "notification_id", "kind"} and len(world.push.attempts) == 1


async def test_only_members_of_the_group_receive_it(world):
    group_id = str(uuid.uuid4())
    member, former = world.new_account(group_id), world.new_account(group_id)
    tokens = [(await world.register(a))[1] for a in (member, former)]
    await world.notify(member, former, group_id=group_id)
    world.group.members[group_id].remove(former)  # after it was accepted
    await world.run_jobs()
    assert len(await world.listed(member)) == 1 and await world.listed(former) == []
    assert [len(world.push.to(t)) for t in tokens] == [1, 0]
    assert (await world.notification(former)).state == "SKIPPED"


async def test_somebody_who_leaves_between_two_attempts_receives_nothing_more(world):
    group_id = str(uuid.uuid4())
    account = world.new_account(group_id)
    await world.register(account)
    world.push.failures = [TemporaryFailure("RATE_LIMITED")]
    await world.notify(account, group_id=group_id)
    await world.run_jobs()
    world.group.members[group_id].clear()
    await world.later(HOUR)
    delivery = (await world.deliveries(account))["PUSH"]
    assert (delivery.state, delivery.error) == ("SKIPPED", "NOT_A_MEMBER") and world.push.sent == []


async def test_nothing_is_delivered_while_group_does_not_answer(world):
    group_id = str(uuid.uuid4())
    account = world.new_account(group_id)
    await world.register(account)
    await world.notify(account, group_id=group_id)
    world.group.down = True
    await world.run_jobs()
    assert await world.listed(account) == [] and not world.push.attempts
    world.group.down = False
    await world.later(HOUR)
    assert len(await world.listed(account)) == len(world.push.sent) == 1


# --- Expiry ---------------------------------------------------------------------------------------------


async def test_nothing_is_delivered_after_it_expired(world):
    account = world.new_account()
    await world.register(account)
    await world.notify(account, expire_time=soon())
    await expire(world, account)
    await world.run_jobs()
    assert await world.listed(account) == [] and not world.push.attempts
    assert (await world.notification(account)).state == "EXPIRED"


async def test_it_can_expire_while_group_is_being_asked(world):
    group_id = str(uuid.uuid4())
    account = world.new_account(group_id)
    await world.register(account)
    await world.notify(account, group_id=group_id, expire_time=soon(1.5))

    async def slow() -> None:
        import asyncio
        await asyncio.sleep(1.6)

    world.group.meanwhile = slow
    await world.run_jobs()
    assert (await world.notification(account)).state == "EXPIRED" and not world.push.attempts


async def test_it_can_expire_between_two_attempts_and_leaves_the_list(world):
    account = world.new_account()
    await world.register(account)
    world.push.failures = [TemporaryFailure("RATE_LIMITED")]
    await world.notify(account, expire_time=soon())
    await world.run_jobs()
    assert len(await world.listed(account)) == 1
    await expire(world, account)
    await world.later(HOUR)
    assert (await world.deliveries(account))["PUSH"].state == "EXPIRED" and len(world.push.attempts) == 1
    assert await world.listed(account) == []


async def test_no_attempt_is_planned_for_after_the_expiry(world):
    account = world.new_account()
    await world.register(account)
    world.push.failures = [TemporaryFailure("RATE_LIMITED")]
    await world.notify(account, expire_time=soon(4))  # the next attempt would be in five seconds
    await world.run_jobs()
    delivery = (await world.deliveries(account))["PUSH"]
    assert (delivery.state, delivery.error, delivery.attempts) == ("EXPIRED", "RATE_LIMITED", 1)


# --- Retries --------------------------------------------------------------------------------------------


@pytest.mark.parametrize(("failure", "category"), [
    (TemporaryFailure("RATE_LIMITED"), "RATE_LIMITED"), (ValueError("secret@example.com"), "UNEXPECTED"),
], ids=["known", "unknown"])
async def test_a_temporary_failure_is_retried_until_it_succeeds_once(world, caplog, failure, category):
    account = world.new_account()
    await world.register(account)
    world.push.failures = [failure, TemporaryFailure("RATE_LIMITED")]
    await world.notify(account)
    await world.run_jobs()
    delivery = (await world.deliveries(account))["PUSH"]
    assert (delivery.state, delivery.error, delivery.attempts) == ("PENDING", category, 1)
    await world.run_jobs()  # not yet due
    assert len(world.push.attempts) == 1
    for _ in range(4):
        await world.later(HOUR)
    delivery = (await world.deliveries(account))["PUSH"]
    assert (delivery.state, delivery.error, delivery.attempts, delivery.provider_reference) == ("SENT", None, 3, "ref-1")
    assert len({a.delivery_id for a in world.push.attempts}) == 1 and len(world.push.sent) == 1
    assert "secret@example.com" not in caplog.text


async def test_a_provider_that_does_not_answer_counts_as_a_failure(world, monkeypatch):
    monkeypatch.setattr(work, "SEND_TIMEOUT", 0.2)
    account = world.new_account()
    await world.register(account)
    world.push.hangs = True
    await world.notify(account)
    await world.run_jobs()
    delivery = (await world.deliveries(account))["PUSH"]
    assert (delivery.state, delivery.error) == ("PENDING", "TIMEOUT")


async def test_a_permanent_failure_is_not_retried(world):
    account = world.new_account()
    await world.register(account)
    world.push.failures = [PermanentFailure("REJECTED")]
    await world.notify(account)
    await world.run_jobs()
    await world.later(HOUR)
    delivery = (await world.deliveries(account))["PUSH"]
    assert (delivery.state, delivery.error, delivery.attempts) == ("FAILED", "REJECTED", 1) and len(world.push.attempts) == 1


async def test_attempts_end_after_a_day_and_the_address_is_erased(world):
    key = uuid.uuid4().hex
    world.email.failures = [TemporaryFailure("DOWN")]
    await world.message(deduplication_id=key, email="a@example.com", expire_time=soon(7 * 86400))
    await world.run_jobs()
    mine = DirectMessage.deduplication_id == key
    async with world.sessions.begin() as session:
        assert await session.scalar(select(DirectMessage.address).where(mine)) == "a@example.com"  # still needed
        await session.execute(update(DirectMessage).where(mine).values(create_time=DirectMessage.create_time - 24 * HOUR))
    await world.later(HOUR)
    async with world.sessions() as session:
        message = await session.scalar(select(DirectMessage).where(mine))
        delivery = await session.scalar(select(Delivery).where(Delivery.message_id == message.message_id))
    assert (delivery.state, message.address, message.data) == ("EXPIRED", None, None) and len(world.email.attempts) == 1


async def test_identity_being_down_only_delays_an_email(world):
    account = world.new_account()
    await world.prefer(account, email=True)
    world.identity.down = True
    await world.notify(account)
    await world.run_jobs()
    assert (await world.deliveries(account))["EMAIL"].error == "IDENTITY_UNAVAILABLE"
    world.identity.down = False
    await world.later(HOUR)
    assert (await world.deliveries(account))["EMAIL"].state == "SENT" and len(world.email.sent) == 1


async def test_one_broken_channel_does_not_hold_up_the_others(world):
    account = world.new_account()
    (_, first), (_, second) = await world.register(account), await world.register(account)
    world.push.failures = [TemporaryFailure("DOWN")]
    await world.prefer(account, email=True)
    await world.notify(account)
    await world.run_jobs()
    assert len(world.push.sent) == len(world.email.sent) == len(await world.listed(account)) == 1
    await world.later(HOUR)
    assert len(world.push.to(first)) == len(world.push.to(second)) == 1


async def test_switching_a_channel_off_stops_what_is_waiting(world):
    account = world.new_account()
    await world.register(account)
    world.push.failures = [TemporaryFailure("DOWN")]
    await world.notify(account)
    await world.run_jobs()
    await world.prefer(account, push=False)
    await world.later(HOUR)
    delivery = (await world.deliveries(account))["PUSH"]
    assert (delivery.state, delivery.error) == ("SKIPPED", "SWITCHED_OFF")


# --- Devices --------------------------------------------------------------------------------------------


async def test_a_token_that_the_provider_no_longer_knows_is_forgotten(world):
    account = world.new_account()
    _, dead = await world.register(account)
    world.push.failures = [UnknownAddress()]
    await world.notify(account)
    await world.run_jobs()
    async with world.sessions() as session:
        assert await session.scalar(select(Device).where(Device.push_token == dead)) is None
    assert (await world.deliveries(account))["PUSH"].error == "UNKNOWN_ADDRESS"


async def test_a_device_belongs_to_whoever_signed_in_last(world):
    """What was waiting for the person before must not appear on the phone of the next one."""
    first, second = world.new_account(), world.new_account()
    old, token = await world.register(first)
    world.push.failures = [TemporaryFailure("DOWN")]
    await world.notify(first)
    await world.run_jobs()
    new, _ = await world.register(second, token)
    assert new != old
    await world.call(first, "UnregisterDevice", m.UnregisterDeviceRequest(device_id=new))  # not theirs: no effect
    await world.later(HOUR)
    assert (await world.deliveries(first))["PUSH"].error == "NO_DEVICE" and world.push.sent == []
    await world.notify(second)
    await world.run_jobs()
    assert len(world.push.to(token)) == 1


# --- Logs and messages ----------------------------------------------------------------------------------


async def test_logs_hold_no_address_token_or_content(world, caplog):
    caplog.set_level(logging.DEBUG)
    account = world.new_account()
    _, token = await world.register(account)
    await world.prefer(account, email=True, sms=True)
    private = [token, *(address for _, address in world.identity.contacts[account]),
               "direct@example.com", "secret-code", "e-secret"]
    failures = [TemporaryFailure("DOWN"), ValueError(" ".join(private)), PermanentFailure("REJECTED")]
    for provider in (world.push, world.email, world.sms):
        provider.failures = list(failures)
    await world.notify(account, data={"event_id": "e-secret"})
    await world.message(email="direct@example.com", data={"code": "secret-code"})
    for _ in range(4):
        await world.later(HOUR)
    logged = "\n".join(str(r.__dict__) for r in caplog.records if r.name.startswith(("notification_svc", "circleup")))
    assert "REJECTED" in logged and "UNEXPECTED" in logged
    for text in (*private, *texts.NOTICES["EVENT_REMINDER"]):
        assert text not in logged


@pytest.mark.parametrize("category", ["", "lower", "with space", "a@example.com", "X" * 41])
def test_a_failure_category_cannot_carry_text(category):
    with pytest.raises(ValueError, match="UPPER_SNAKE_CASE"):
        DeliveryFailure(category)


def test_every_kind_has_a_text():
    kinds = {name.removeprefix("NOTIFICATION_KIND_") for name in m.NotificationKind.keys()} - {"UNSPECIFIED"}
    assert kinds == {*texts.NOTICES, *texts.DIRECT}


def test_a_name_cannot_add_lines_or_placeholders_to_a_message():
    title, body = texts.direct("ORGANIZATION_INVITATION", {"organization_name": "A\r\nBcc: x {token}", "token": "t"})
    assert title == "Invitation to A Bcc: x {token}" and "\n" not in body and body.endswith(": t")


def test_an_invitation_names_the_website_and_a_code_does_not():
    web = "https://circleup.example"
    assert texts.direct("GROUP_INVITATION", {"group_name": "Hikers"}, web)[1].endswith(f"this address.\n\n{web}")
    assert "http" not in texts.direct("GROUP_INVITATION", {"group_name": "Hikers"})[1]
    assert "http" not in texts.direct("CONTACT_VERIFICATION", {"code": "123456"}, web)[1]


@pytest.mark.parametrize(("value", "origin"), [
    ("", ""), ("https://a.example/", "https://a.example"), ("http://localhost:3000", "http://localhost:3000"),
    ("http://a.example", None), ("https://a.example/x", None), ("javascript:x", None)])
def test_the_address_of_the_website_is_checked(monkeypatch, value, origin):
    monkeypatch.setenv("CIRCLEUP_WEB_ORIGIN", value)
    if origin is None:
        with pytest.raises(ConfigurationError):
            web_origin()
    else:
        assert web_origin() == origin
