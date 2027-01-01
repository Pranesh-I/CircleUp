"""Shared fixtures: ``db_session``, ``db_engine``, ``database``, ``pki``, ``world`` and ``fails``.

``world`` is the real service on a real database, called over mTLS, with fakes of Group and Identity. Its data is
committed, so every test uses its own random group and accounts.
"""
import uuid
from contextlib import asynccontextmanager, contextmanager

import grpc
import pytest
from fakes import FakeGroup, FakeGroupService, FakeIdentityService, FakeNotificationService
from sqlalchemy import func, select, update

from circleup.expense.v1 import expense_pb2 as m
from circleup.expense.v1 import expense_pb2_grpc
from circleup.group.v1 import group_pb2_grpc
from circleup.identity.v1 import identity_pb2_grpc
from circleup.notification.v1 import notification_pb2_grpc
from circleup_db import session_factory
from circleup_grpc import error_reason, secure_channel
from circleup_grpc.context import actor_var, idempotency_key_var
from circleup_grpc.testing import client_tls, serve, signed_actor
from expense_svc.app import Dependencies
from expense_svc.models import Expense, ExpenseShare, LedgerEntry, PaymentReminder
from expense_svc.peers import GroupClient, IdentityClient, NotificationClient
from expense_svc.service import ExpenseService

pytest_plugins = ["circleup_db.testing", "circleup_grpc.testing"]


class World:
    def __init__(self, sessions, group, identity, stub, pki, notification=None) -> None:
        self.sessions, self.group, self.identity, self.stub, self.pki = sessions, group, identity, stub, pki
        self.notification: FakeNotificationService = notification

    def new_group(self, members: int = 3) -> tuple[str, list[str]]:
        """A group, and its members in order of their IDs. The first one is the owner."""
        group_id, people = str(uuid.uuid4()), sorted(str(uuid.uuid4()) for _ in range(members))
        self.group.groups[group_id] = FakeGroup(people[0], list(people))
        return group_id, people

    async def call(self, account_id: str | None, method: str, request, key: str | None = None):
        """Call as the gateway, on behalf of ``account_id``."""
        actor = actor_var.set(signed_actor(self.pki, account_id) if account_id else None)
        used = idempotency_key_var.set(key)
        try:
            return await getattr(self.stub, method)(request, timeout=30)
        finally:
            idempotency_key_var.reset(used)
            actor_var.reset(actor)

    async def spend(self, creator: str, group_id: str, amount: int, shares, /, *, key: str | None = None,
                    **values) -> m.Expense:
        """``shares``: a list of accounts for an equal split, else a dict of exact amounts or of basis points."""
        request = m.CreateExpenseRequest(**({"group_id": group_id, "description": "Dinner", "payer_account_id": creator,
                                             "currency_code": "INR", "amount_minor": amount, **split(shares)} | values))
        return (await self.call(creator, "CreateExpense", request, key or uuid.uuid4().hex)).expense

    async def change(self, account_id: str, expense: m.Expense, **values) -> m.Expense:
        request = m.UpdateExpenseRequest(**({
            "group_id": expense.group_id, "expense_id": expense.expense_id, "description": expense.description,
            "payer_account_id": expense.payer_account_id, "amount_minor": expense.amount_minor,
            "split_method": expense.split_method, "shares": expense.shares, "expense_time": expense.expense_time,
            "expected_version": expense.version} | values))
        return (await self.call(account_id, "UpdateExpense", request)).expense

    async def void(self, account_id: str, expense: m.Expense) -> m.Expense:
        return (await self.call(account_id, "VoidExpense", m.VoidExpenseRequest(
            group_id=expense.group_id, expense_id=expense.expense_id))).expense

    async def propose(self, proposer: str, group_id: str, payer: str, payee: str, amount: int, key: str | None = None):
        return (await self.call(proposer, "ProposeSettlement", m.ProposeSettlementRequest(
            group_id=group_id, payer_account_id=payer, payee_account_id=payee, amount_minor=amount),
            key or uuid.uuid4().hex)).settlement

    async def decide(self, account_id: str, what: str, settlement: m.Settlement) -> m.Settlement:
        """``what``: Confirm, Reject or Cancel."""
        request = getattr(m, f"{what}SettlementRequest")(
            group_id=settlement.group_id, settlement_id=settlement.settlement_id)
        return (await self.call(account_id, f"{what}Settlement", request)).settlement

    async def settle(self, group_id: str, payer: str, payee: str, amount: int) -> m.Settlement:
        return await self.decide(payee, "Confirm", await self.propose(payer, group_id, payer, payee, amount))

    async def settlements(self, account_id: str, group_id: str, **values) -> list[m.Settlement]:
        return list((await self.call(account_id, "ListSettlements", m.ListSettlementsRequest(
            group_id=group_id, **values))).settlements)

    async def remind(self, account_id: str, group_id: str, debtor: str, key: str | None = None) -> m.RemindDebtorResponse:
        return await self.call(account_id, "RemindDebtor", m.RemindDebtorRequest(
            group_id=group_id, debtor_account_id=debtor), key)

    async def pass_time(self, group_id: str, passed) -> None:
        """As if the reminders of this group were older."""
        async with self.sessions.begin() as session:
            await session.execute(update(PaymentReminder).where(PaymentReminder.group_id == uuid.UUID(group_id))
                                  .values(remind_time=PaymentReminder.remind_time - passed))

    async def balances(self, account_id: str, group_id: str) -> dict[str, int]:
        reply = await self.call(account_id, "GetBalances", m.GetBalancesRequest(group_id=group_id))
        found = {b.account_id: b.net_minor for b in reply.balances}
        assert sum(found.values()) == 0
        return found

    async def owed(self, account_id: str, group_id: str) -> dict[str, int]:
        """The account's direct claims in one group; negative what it owes."""
        reply = await self.call(account_id, "GetMyObligations", m.GetMyObligationsRequest())
        return {o.counterparty_account_id: o.net_minor for o in reply.obligations if o.group_id == group_id}

    async def books(self, group_id: str) -> dict[str, int]:
        """Everybody's balance, after recomputing it from the expenses and confirmed settlements themselves.

        This does not use the service's own sums: the ledger must agree with the records that caused it.
        """
        key, expected, ledger = uuid.UUID(group_id), {}, {}
        async with self.sessions() as session:
            for expense in await session.scalars(select(Expense).where(Expense.group_id == key)):
                shares = list(await session.scalars(select(ExpenseShare).where(ExpenseShare.expense_id == expense.expense_id)))
                assert sum(s.amount_minor for s in shares) == expense.amount_minor
                if expense.status == "ACTIVE":
                    expected[expense.payer_account_id] = expected.get(expense.payer_account_id, 0) + expense.amount_minor
                    for share in shares:
                        expected[share.account_id] = expected.get(share.account_id, 0) - share.amount_minor
            entries = list(await session.scalars(select(LedgerEntry).where(LedgerEntry.group_id == key)))
        for entry in entries:
            ledger[entry.creditor_account_id] = ledger.get(entry.creditor_account_id, 0) + entry.amount_minor
            ledger[entry.debtor_account_id] = ledger.get(entry.debtor_account_id, 0) - entry.amount_minor
        paid = [e for e in entries if e.settlement_id]
        for entry in paid:  # the payer is the new creditor
            expected[entry.creditor_account_id] = expected.get(entry.creditor_account_id, 0) + entry.amount_minor
            expected[entry.debtor_account_id] = expected.get(entry.debtor_account_id, 0) - entry.amount_minor
        assert sum(ledger.values()) == 0
        assert {a: n for a, n in ledger.items() if n} == {a: n for a, n in expected.items() if n}
        return {a: n for a, n in ledger.items() if n}

    async def count(self, model, group_id: str) -> int:
        async with self.sessions() as session:
            return await session.scalar(select(func.count()).select_from(model).where(model.group_id == uuid.UUID(group_id)))


def split(shares) -> dict:
    if isinstance(shares, dict):
        return {"split_method": m.SPLIT_METHOD_EXACT,
                "shares": [m.Share(account_id=a, amount_minor=n) for a, n in shares.items()]}
    return {"split_method": m.SPLIT_METHOD_EQUAL, "shares": [m.Share(account_id=a) for a in shares]}


def percent(points: dict[str, int]) -> dict:
    return {"split_method": m.SPLIT_METHOD_PERCENTAGE,
            "shares": [m.Share(account_id=a, basis_points=n) for a, n in points.items()]}


def amounts(expense: m.Expense) -> dict[str, int]:
    return {s.account_id: s.amount_minor for s in expense.shares}


@asynccontextmanager
async def expense_service(sessions, group_port: int, identity_port: int, pki, notification_port: int = 1):
    """The real service behind mTLS, with its real clients. Gives a stub that calls as the gateway. Port 1: nobody answers."""

    def connect(service, port, workload):
        return secure_channel(service, client_tls(workload, pki), host="127.0.0.1", port=port, retries=False)

    async with (connect("group-svc", group_port, "expense-svc") as to_group,
                connect("identity-svc", identity_port, "expense-svc") as to_identity,
                connect("notification-svc", notification_port, "expense-svc") as to_notification):
        deps = Dependencies(sessions, GroupClient(to_group), IdentityClient(to_identity), NotificationClient(to_notification))
        async with (serve("expense-svc", [lambda s: expense_pb2_grpc.add_ExpenseServiceServicer_to_server(
                ExpenseService(deps), s)], pki) as port, connect("expense-svc", port, "api-gateway") as channel):
            yield expense_pb2_grpc.ExpenseServiceStub(channel)


@pytest.fixture
async def world(db_engine, pki):
    group, identity, notification = FakeGroupService(), FakeIdentityService(), FakeNotificationService()
    sessions = session_factory(db_engine)
    async with (serve("group-svc", [lambda s: group_pb2_grpc.add_GroupServiceServicer_to_server(group, s)], pki) as one,
                serve("identity-svc", [lambda s: identity_pb2_grpc.add_IdentityServiceServicer_to_server(identity, s)],
                      pki) as two,
                serve("notification-svc", [lambda s: notification_pb2_grpc.add_NotificationServiceServicer_to_server(
                    notification, s)], pki) as three, expense_service(sessions, one, two, pki, three) as stub):
        yield World(sessions, group, identity, stub, pki, notification)


@pytest.fixture
def fails():
    """Expect an RPC error with a gRPC status and a CircleUp reason."""

    @contextmanager
    def expect(code: str, reason: str | None = None):
        with pytest.raises(grpc.aio.AioRpcError) as info:
            yield
        assert (info.value.code().name, error_reason(info.value)) == (code, reason or code)

    return expect
