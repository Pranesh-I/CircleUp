"""CU-029: services verify who a call acts for without trusting the calling workload."""
from __future__ import annotations

import base64
import json
import time

import grpc
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa

from circleup.group.v1 import group_pb2, group_pb2_grpc
from circleup.identity.v1 import identity_pb2, identity_pb2_grpc
from circleup_grpc import Actor, ConfigurationError, PrincipalSigner, Unauthenticated, error_reason, secure_channel
from circleup_grpc import testing as kit
from circleup_grpc.context import PRINCIPAL_KEY, actor_var
from circleup_grpc.interceptors import required_principal
from circleup_grpc.principal import LEEWAY_SECONDS, LIFETIME_SECONDS, MAX_TOKEN_LENGTH, PrincipalVerifier
from circleup_grpc.testing import client_tls, serve, signed_actor


def verifier(pki, **options) -> PrincipalVerifier:
    return PrincipalVerifier(client_tls("group-svc", pki).ca, **options)


def test_round_trip_keeps_the_token_and_hides_personal_data(pki):
    actor = signed_actor(pki, "a1", "s1", ["email:ann@example.com"])
    verified = verifier(pki).verify(actor.token)
    assert verified == Actor("a1", "s1") and verified.token == actor.token
    assert verified.verified_contacts == ("email:ann@example.com",)
    assert "ann@" not in repr(verified) and actor.token not in repr(verified)


@pytest.mark.parametrize("workload", ["api-gateway", "group-svc", "no-uri", "foreign-domain", "untrusted-client"])
def test_only_identity_can_sign(pki, workload):
    """The gateway and every other service hold a valid certificate, and still cannot name a user."""
    forged = PrincipalSigner(client_tls(workload, pki)).sign("victim", "s1")
    with pytest.raises(Unauthenticated):
        verifier(pki).verify(forged)


def test_a_foreign_authority_cannot_impersonate_identity(pki, tmp_path):
    key, certificate = kit._ca("Another CA")
    folder = kit._write(tmp_path / "identity", certificate, *kit._leaf(key, certificate, "identity-svc"))
    forged = PrincipalSigner(kit.TlsMaterial.from_dir(folder)).sign("victim", "s1")
    with pytest.raises(Unauthenticated):
        verifier(pki).verify(forged)


def test_identitys_certificate_does_not_help_another_key(pki):
    version, certificate, claims, _ = signed_actor(pki, "victim").token.split(".")
    other = PrincipalSigner(client_tls("api-gateway", pki)).sign("victim", "s").split(".")[3]
    with pytest.raises(Unauthenticated):
        verifier(pki).verify(f"{version}.{certificate}.{claims}.{other}")


def test_changed_claims_are_refused(pki):
    version, certificate, claims, signature = signed_actor(pki, "a1").token.split(".")
    decoded = json.loads(base64.urlsafe_b64decode(claims + "=="))
    changed = base64.urlsafe_b64encode(json.dumps({**decoded, "acc": "victim"}).encode()).rstrip(b"=").decode()
    with pytest.raises(Unauthenticated):
        verifier(pki).verify(f"{version}.{certificate}.{changed}.{signature}")


@pytest.mark.parametrize("token", ["x", "v1.a.b.c", "v1...", "....", "é", "v2.a.b.c", "x" * (MAX_TOKEN_LENGTH + 1)])
def test_malformed_tokens_are_refused(pki, token):
    with pytest.raises(Unauthenticated):
        verifier(pki).verify(token)


@pytest.mark.parametrize(("age", "valid"), [
    (-LEEWAY_SECONDS - 2, False), (-LEEWAY_SECONDS + 2, True), (LIFETIME_SECONDS - 1, True),
    (LIFETIME_SECONDS + LEEWAY_SECONDS + 1, False)])
def test_lifetime(pki, age, valid):
    token = signed_actor(pki, "a1").token
    check = verifier(pki, clock=lambda: time.time() + age)
    if valid:
        assert check.verify(token).account_id == "a1"
    else:
        with pytest.raises(Unauthenticated):
            check.verify(token)


def test_a_known_certificate_still_expires(pki):
    now = time.time()
    moment = [now]
    check = verifier(pki, clock=lambda: moment[0])
    check.verify(signed_actor(pki, "a1").token)
    moment[0] = now + 2 * 86400  # test certificates last a day
    late = PrincipalSigner(client_tls("identity-svc", pki), clock=lambda: moment[0]).sign("a1", "s1")
    with pytest.raises(Unauthenticated):
        check.verify(late)


def test_rsa_keys_like_the_real_pki_fit_in_metadata(tmp_path, monkeypatch):
    monkeypatch.setattr(kit, "_key", lambda: rsa.generate_private_key(65537, 2048))
    key, certificate = kit._ca("RSA CA")
    folder = kit._write(tmp_path / "identity", certificate, *kit._leaf(key, certificate, "identity-svc"))
    tls = kit.TlsMaterial.from_dir(folder)
    token = PrincipalSigner(tls).sign("a" * 36, "s" * 36, [f"email:{'x' * 320}", "phone:+911234567890"])
    assert PrincipalVerifier(tls.ca).verify(token).account_id == "a" * 36 and len(token) < 4096


def test_bad_material_is_a_configuration_error(pki):
    with pytest.raises(ConfigurationError):
        PrincipalVerifier(b"-----BEGIN CERTIFICATE-----\nx\n-----END CERTIFICATE-----\n")
    with pytest.raises(ConfigurationError):
        PrincipalSigner(kit.TlsMaterial(b"", client_tls("identity-svc", pki).certificate, b"nonsense"))


def test_contracts_decide_who_must_be_named():
    group, identity = "/circleup.group.v1.GroupService", "/circleup.identity.v1.IdentityService"
    assert required_principal(f"{group}/GetGroup") == "account"
    assert required_principal(f"{identity}/RegisterAccount") == "subject"
    assert required_principal(f"{group}/Authorize") is None and required_principal("/x.Y/Z") is None


class Group(group_pb2_grpc.GroupServiceServicer):
    def __init__(self):
        self.actors = []

    async def GetGroup(self, request, context):
        self.actors.append(actor_var.get())
        return group_pb2.GetGroupResponse()

    async def Authorize(self, request, context):
        self.actors.append(actor_var.get())
        return group_pb2.AuthorizeResponse()


class Identity(identity_pb2_grpc.IdentityServiceServicer):
    async def RegisterAccount(self, request, context):
        return identity_pb2.RegisterAccountResponse()


@pytest.mark.parametrize(("token", "code", "reason"), [
    (lambda pki: None, "UNAUTHENTICATED", "UNAUTHENTICATED"),
    (lambda pki: PrincipalSigner(client_tls("api-gateway", pki)).sign("victim", "s"), "UNAUTHENTICATED", "UNAUTHENTICATED"),
    (lambda pki: signed_actor(pki, "").token, "PERMISSION_DENIED", "ACCOUNT_NOT_REGISTERED"),
    (lambda pki: signed_actor(pki, "a1").token, None, None),
])
async def test_public_methods_need_a_signed_account(pki, token, code, reason):
    """The caller is the real gateway certificate, so this is what a compromised gateway could try."""
    actor_var.set(None)
    handler, value = Group(), token(pki)
    old_style = (("circleup-actor-id", "victim"), ("circleup-actor-subject", "victim"))
    metadata = (*old_style, *(((PRINCIPAL_KEY, value),) if value else ()))
    async with (serve("group-svc", [lambda s: group_pb2_grpc.add_GroupServiceServicer_to_server(handler, s)], pki) as port,
                secure_channel("group-svc", client_tls("api-gateway", pki), host="127.0.0.1", port=port) as channel):
        call = group_pb2_grpc.GroupServiceStub(channel).GetGroup(group_pb2.GetGroupRequest(), metadata=metadata)
        if code is None:
            await call
            assert [a.account_id for a in handler.actors] == ["a1"]
            return
        with pytest.raises(grpc.aio.AioRpcError) as info:
            await call
    assert (info.value.code().name, error_reason(info.value)) == (code, reason) and not handler.actors


async def test_internal_methods_accept_no_user_but_never_a_false_one(pki):
    actor_var.set(None)
    handler = Group()
    async with (serve("group-svc", [lambda s: group_pb2_grpc.add_GroupServiceServicer_to_server(handler, s)], pki) as port,
                secure_channel("group-svc", client_tls("media-svc", pki), host="127.0.0.1", port=port) as channel):
        authorize = group_pb2_grpc.GroupServiceStub(channel).Authorize
        await authorize(group_pb2.AuthorizeRequest(), metadata=(("circleup-actor-id", "victim"),))
        assert handler.actors == [None], "unsigned metadata names nobody"
        forged = PrincipalSigner(client_tls("media-svc", pki)).sign("victim", "s")
        with pytest.raises(grpc.aio.AioRpcError) as info:
            await authorize(group_pb2.AuthorizeRequest(), metadata=((PRINCIPAL_KEY, forged),))
    assert info.value.code() == grpc.StatusCode.UNAUTHENTICATED and len(handler.actors) == 1


async def test_registration_needs_a_subject_only(pki):
    actor_var.set(signed_actor(pki, "", "s1"))
    async with (serve("identity-svc", [lambda s: identity_pb2_grpc.add_IdentityServiceServicer_to_server(Identity(), s)],
                      pki) as port,
                secure_channel("identity-svc", client_tls("api-gateway", pki), host="127.0.0.1", port=port) as channel):
        await identity_pb2_grpc.IdentityServiceStub(channel).RegisterAccount(identity_pb2.RegisterAccountRequest())
