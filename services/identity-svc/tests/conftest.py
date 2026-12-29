"""Shared fixtures: ``db_session``, ``db_engine``, ``database`` and ``pki``, and a running service.

``world`` is identity-svc on a real port with mTLS and a real database. Cognito is
replaced by a local RSA key behind the real verifier; Group and Notification are fakes.
"""
from __future__ import annotations

import datetime as dt
import json
import time
import uuid
from contextlib import AsyncExitStack

import grpc
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from sqlalchemy import select, text

from circleup.common.v1 import events_pb2
from circleup.group.v1 import group_pb2
from circleup.identity.v1 import identity_pb2, identity_pb2_grpc
from circleup_db import session_factory
from circleup_grpc import PrincipalSigner, Unavailable, error_reason, secure_channel
from circleup_grpc.context import actor_var
from circleup_grpc.testing import client_tls, serve, signed_actor
from identity_svc import runtime as runtime_module
from identity_svc.cognito import CognitoTokens
from identity_svc.config import IdentitySettings
from identity_svc.models import Account, Contact, Membership, Organization, messaging
from identity_svc.service import IdentityService

pytest_plugins = ["circleup_db.testing", "circleup_grpc.testing"]
ISSUER = "https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_test"
CLIENT = "webclient1"
KEY = rsa.generate_private_key(65537, 2048)
OTHER_KEY = rsa.generate_private_key(65537, 2048)


def jwk(key, kid: str) -> dict:
    return {**json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(key.public_key())), "kid": kid, "alg": "RS256", "use": "sig"}


def access_token(subject: str = "s1", *, key=KEY, kid: str = "k1", algorithm: str = "RS256", **changes) -> str:
    """A token like Cognito's. A claim set to None is left out."""
    now = int(time.time())
    claims = {"sub": subject, "iss": ISSUER, "client_id": CLIENT, "token_use": "access", "scope": "openid email phone",
              "auth_time": now, "iat": now, "exp": now + 3600, "username": subject, **changes}
    return jwt.encode({k: v for k, v in claims.items() if v is not None}, key, algorithm, headers={"kid": kid})


class Cognito:
    """The three HTTPS documents Identity reads."""

    def __init__(self):
        self.keys, self.users, self.calls, self.down = [jwk(KEY, "k1")], {}, [], False

    async def fetch(self, url: str, token: str) -> dict:
        self.calls.append(url)
        if self.down:
            raise OSError("no route")
        if url == f"{ISSUER}/.well-known/jwks.json":
            return {"keys": self.keys}
        if url == f"{ISSUER}/.well-known/openid-configuration":
            return {"userinfo_endpoint": "https://login.test/oauth2/userInfo"}
        assert url == "https://login.test/oauth2/userInfo"
        subject = jwt.decode(token, options={"verify_signature": False})["sub"]
        return {"sub": subject, **self.users.get(subject, {})}


class FakeGroup:
    """Group's contract until its track is merged: composed age rules and shared groups."""

    def __init__(self):
        self.rules = group_pb2.RuleSet(registration_minimum_age=18)
        self.visible: dict[str, set[str]] = {}
        self.asked: list = []
        self.down = False

    async def registration_rules(self, region, organization_id):
        self.asked.append((region, organization_id))
        if self.down:
            raise Unavailable("The rules cannot be checked at the moment")
        return self.rules

    async def visible_profiles(self, account_id, targets):
        self.asked.append((account_id, tuple(targets)))
        if self.down:
            raise Unavailable("Group membership cannot be checked at the moment")
        return self.visible.get(account_id, set())


class FakeMessages:
    def __init__(self):
        self.sent, self.down = [], False

    async def send(self, kind, contact, address, deduplication_id, data, expire_time):
        if self.down:
            raise Unavailable("The message cannot be sent at the moment")
        self.sent.append((kind, address, data))


class World:
    def __init__(self, sessions, pki, port, handler, stack):
        self.sessions, self.pki, self.handler = sessions, pki, handler
        self.cognito, self.group, self.messages = Cognito(), FakeGroup(), FakeMessages()
        self.now = dt.datetime.now(dt.timezone.utc)
        self._port, self._stack, self._stubs = port, stack, {}
        self.settings = IdentitySettings(ISSUER, frozenset({CLIENT}), contact_reference_key=b"synthetic-contact-reference-key!")
        self.tokens = CognitoTokens(self.settings, fetch=self.cognito.fetch)
        handler.runtime = runtime_module.Runtime(sessions, self.tokens, PrincipalSigner(client_tls("identity-svc", pki)),
                                                 self.group, self.messages, self.settings, lambda: self.now)

    async def stub(self, workload: str = "api-gateway") -> identity_pb2_grpc.IdentityServiceStub:
        if workload not in self._stubs:
            channel = await self._stack.enter_async_context(
                secure_channel("identity-svc", client_tls(workload, self.pki), host="127.0.0.1", port=self._port))
            self._stubs[workload] = identity_pb2_grpc.IdentityServiceStub(channel)
        return self._stubs[workload]

    async def call(self, method: str, actor=None, *, workload: str = "api-gateway", **fields):
        """Call as ``actor``: an account ID, or an Actor for somebody who has not registered."""
        if isinstance(actor, (str, uuid.UUID)):
            actor = signed_actor(self.pki, str(actor))
        actor_var.set(actor)
        request = getattr(identity_pb2, f"{method}Request")(**fields)
        return await getattr(await self.stub(workload), method)(request)

    async def refused(self, method: str, actor=None, **fields) -> str:
        """The reason of the expected failure."""
        with pytest.raises(grpc.aio.AioRpcError) as info:
            await self.call(method, actor, **fields)
        return error_reason(info.value) or info.value.code().name

    async def account(self, name: str = "Ann", *, born: dt.date = dt.date(1990, 1, 1), status: str = "ACTIVE",
                      platform_admin: bool = False, email: str | None = None, subject: str | None = None) -> str:
        async with self.sessions.begin() as session:
            account = Account(subject=subject or uuid.uuid4().hex, display_name=name, date_of_birth=born, status=status,
                              platform_admin=platform_admin, region="IN")
            session.add(account)
            await session.flush()
            if email:
                session.add(Contact(account_id=account.id, kind="EMAIL", address=email, verified_time=self.now))
            return str(account.id)

    async def organization(self, *, admins=(), members=(), region: str = "IN", name: str = "Pilot") -> str:
        async with self.sessions.begin() as session:
            organization = Organization(name=name, region=region)
            session.add(organization)
            await session.flush()
            for role, accounts in (("ADMIN", admins), ("MEMBER", members)):
                session.add_all(Membership(organization_id=organization.id, account_id=uuid.UUID(a), role=role) for a in accounts)
            return str(organization.id)

    async def roles(self, organization: str) -> dict[str, str]:
        async with self.sessions() as session:
            rows = await session.execute(select(Membership.account_id, Membership.role).where(
                Membership.organization_id == uuid.UUID(organization)))
            return {str(a): r for a, r in rows}

    async def audits(self) -> list[events_pb2.AuditRecorded]:
        async with self.sessions() as session:
            bodies = await session.scalars(select(messaging.outbox.c.body).order_by(messaging.outbox.c.create_time))
            return [events_pb2.DomainEvent.FromString(b).audit_recorded for b in bodies]


@pytest.fixture
async def world(db_engine, pki):
    async with db_engine.begin() as connection:
        await connection.execute(text("DELETE FROM accounts"))
        await connection.execute(text("DELETE FROM organizations"))
        await connection.execute(text("DELETE FROM outbox"))
    handler = IdentityService()
    register = [lambda s: identity_pb2_grpc.add_IdentityServiceServicer_to_server(handler, s)]
    async with serve("identity-svc", register, pki) as port, AsyncExitStack() as stack:
        yield World(session_factory(db_engine), pki, port, handler, stack)
