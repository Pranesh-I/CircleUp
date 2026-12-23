"""Contact matching for CU-054: who may ask, what the answer reveals, and what counts as a match."""
from __future__ import annotations

import datetime as dt
import logging

import pytest

from circleup.identity.v1 import identity_pb2 as pb
from circleup_grpc import ConfigurationError, PrincipalSigner
from circleup_grpc.context import Actor
from circleup_grpc.testing import client_tls, signed_actor
from identity_svc.config import IdentitySettings

EMAIL, PHONE = pb.CONTACT_KIND_EMAIL, pb.CONTACT_KIND_PHONE
ASK = {"GetContactReference": {"kind": EMAIL, "address": "ann@example.com"}, "GetMyContactReferences": {}}


async def reference(world, actor, address="ann@example.com", kind=EMAIL) -> bytes:
    return (await world.call("GetContactReference", actor, workload="group-svc", kind=kind, address=address)).reference


async def mine(world, actor) -> list[bytes]:
    return list((await world.call("GetMyContactReferences", actor, workload="group-svc")).references)


async def test_only_the_account_with_the_verified_address_matches(world):
    ann, bob = await world.account(email="ann@example.com"), await world.account(email="bob@example.com")
    invited = await reference(world, bob)
    assert len(invited) == 32 and await mine(world, ann) == [invited]
    assert invited not in await mine(world, bob)
    assert await reference(world, bob, "  ANN@Example.com ") == invited, "normalized like a contact"


async def test_an_unverified_contact_never_matches(world):
    ann, inviter = await world.account(), await world.account()
    started = await world.call("StartContactVerification", ann, kind=PHONE, address="+911234567890")
    assert await mine(world, ann) == []
    code = world.messages.sent[-1][2]["code"]
    await world.call("ConfirmContactVerification", ann, contact_id=started.contact.contact_id, code=code)
    assert await mine(world, ann) == [await reference(world, inviter, "+911234567890", PHONE)]


@pytest.mark.parametrize("method", ASK)
async def test_a_suspended_deleted_or_unknown_account_is_refused(world, method):
    accounts = [await world.account(email=f"{status}@example.com".lower(), status=status) for status in ("SUSPENDED", "DELETED")]
    for account in (*accounts, "00000000-0000-4000-8000-000000000000"):
        assert await world.refused(method, account, workload="group-svc", **ASK[method]) == "ACCOUNT_NOT_ACTIVE"


@pytest.mark.parametrize("method", ASK)
async def test_group_cannot_ask_without_a_signed_user(world, method):
    victim = await world.account(email="ann@example.com")
    forged = PrincipalSigner(client_tls("group-svc", world.pki)).sign(victim, "s")
    for actor in (None, Actor(victim, "s", token=forged), signed_actor(world.pki, "", "not-registered")):
        assert await world.refused(method, actor, workload="group-svc", **ASK[method]) == "UNAUTHENTICATED"


@pytest.mark.parametrize("method", ASK)
async def test_every_other_workload_is_refused(world, method):
    account = await world.account()
    for workload in ("api-gateway", "expense-svc", "notification-svc", "media-svc", "location-worker"):
        assert await world.refused(method, account, workload=workload, **ASK[method]) == "PEER_NOT_AUTHORIZED", workload


async def test_the_answer_does_not_tell_whether_an_address_is_known(world, monkeypatch):
    inviter = await world.account()
    await world.account(email="known@example.com")
    known, unknown = [await reference(world, inviter, a) for a in ("known@example.com", "unknown@example.com")]
    assert len(known) == len(unknown) == 32 and known != unknown
    fields = [f.name for f in pb.GetContactReferenceResponse.DESCRIPTOR.fields]
    assert fields == ["reference"], "nothing that could depend on an account"
    assert not pb.GetMyContactReferencesRequest.DESCRIPTOR.fields, "nobody else can be asked about"
    for kind, address in ((EMAIL, "not an address"), (PHONE, "ann@example.com"), (0, "ann@example.com")):
        assert await world.refused("GetContactReference", inviter, workload="group-svc", kind=kind, address=address
                                   ) == "INVALID_ARGUMENT"


async def test_no_address_in_answers_or_logs(world, caplog):
    caplog.set_level(logging.DEBUG)
    ann = await world.account(email="ann@example.com")
    answers = [await reference(world, ann), *await mine(world, ann)]
    await world.refused("GetContactReference", ann, workload="group-svc", kind=EMAIL, address="broken ann@example.com")
    assert all(b"ann" not in a and b"example" not in a for a in answers)
    logged = "".join(str(vars(r)) for r in caplog.records if r.name.startswith(("circleup", "identity")))
    assert "GetContactReference" in logged, "the calls are logged, without their content"
    assert "example.com" not in logged


async def test_references_depend_on_the_key_and_need_one(world):
    ann = await world.account(email="ann@example.com")
    before = await mine(world, ann)
    runtime = world.handler.runtime
    for key in (b"another-synthetic-reference-key!", b""):
        object.__setattr__(runtime, "settings", IdentitySettings(contact_reference_key=key))
        if key:
            assert (after := await mine(world, ann)) != before and len(after) == 1
        else:
            assert await world.refused("GetMyContactReferences", ann, workload="group-svc") == "UNAVAILABLE"


def test_the_key_comes_from_a_file_and_stays_out_of_sight(tmp_path):
    file = tmp_path / "key"
    file.write_text("k" * 64)
    settings = IdentitySettings.from_env({"CIRCLEUP_CONTACT_REFERENCE_KEY_FILE": str(file)})
    assert settings.contact_reference_key == b"k" * 64 and "kkkk" not in repr(settings)
    for content in ("", "short"):
        file.write_text(content)
        with pytest.raises(ConfigurationError):
            IdentitySettings.from_env({"CIRCLEUP_CONTACT_REFERENCE_KEY_FILE": str(file)})
    with pytest.raises(ConfigurationError, match="not readable"):
        IdentitySettings.from_env({"CIRCLEUP_CONTACT_REFERENCE_KEY_FILE": str(tmp_path / "missing")})


def test_the_approved_lifetimes_are_the_defaults():
    settings = IdentitySettings.from_env({})
    assert (settings.invitation_lifetime, settings.code_lifetime) == (dt.timedelta(days=7), dt.timedelta(minutes=10))
