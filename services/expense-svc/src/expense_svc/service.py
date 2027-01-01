"""ExpenseService RPC handlers. The contract is proto/circleup/expense/v1/expense.proto.

Group decides who may do what, at the time of each request. Expense decides what is somebody's own: only the creator
changes or voids an expense, and only the two people of a direct debt settle it, also after leaving the group.
"""
from __future__ import annotations

import datetime as dt
import unicodedata
import uuid
from collections.abc import Callable, Iterable

from google.protobuf.timestamp_pb2 import Timestamp

from circleup.common.v1 import actions_pb2
from circleup.expense.v1 import expense_pb2 as m
from circleup.expense.v1 import expense_pb2_grpc
from circleup_grpc import (
    Conflict,
    FailedPrecondition,
    InvalidArgument,
    NotFound,
    PermissionDenied,
    ServiceError,
    current_actor,
)

from . import money, paging, store
from .app import Dependencies
from .currencies import CURRENCIES, describe
from .models import (
    DESCRIPTION_LENGTH,
    MAXIMUM_AMOUNT,
    Expense,
    ExpenseShare,
    ExpenseStatus,
    Ledger,
    PaymentReminder,
    Settlement,
    SettlementStatus,
    SplitMethod,
    idempotency,
)
from .peers import Access

_METHODS = {m.SPLIT_METHOD_EQUAL: SplitMethod.EQUAL, m.SPLIT_METHOD_EXACT: SplitMethod.EXACT,
            m.SPLIT_METHOD_PERCENTAGE: SplitMethod.PERCENTAGE}
#: How often somebody can remind the same person in a group.
_REMIND_AGAIN = dt.timedelta(hours=24)
#: Makes the ID of a reminder from who, whom and when.
_REMINDERS = uuid.UUID("0b8f6d0e-6f0c-4a43-9c86-4d7a51c6a2f9")
_EARLIEST = dt.datetime(1970, 1, 1, tzinfo=dt.timezone.utc)


class ExpenseService(expense_pb2_grpc.ExpenseServiceServicer):
    def __init__(self, dependencies: Dependencies | None) -> None:
        #: None only in a server without a lifespan, which can say what it offers but not do it.
        self._deps: Dependencies = dependencies  # type: ignore[assignment]

    async def _authorize(self, request, action: actions_pb2.Action) -> tuple[str, uuid.UUID, Access]:
        """The caller, the group and its members, if Group allows ``action`` now."""
        account_id = current_actor().account_id
        access = await self._deps.group.authorize(account_id, request.group_id, action)
        group_id = store.parse_id(request.group_id)
        if group_id is None:  # Group allowed it, so this cannot be a real group
            raise NotFound("No such group")
        return account_id, group_id, access

    # --- Expenses -------------------------------------------------------------------------------------

    async def CreateExpense(self, request, context):
        account_id, group_id, access = await self._authorize(request, actions_pb2.ACTION_EXPENSE_CREATE)

        async def create() -> m.CreateExpenseResponse:
            if request.currency_code not in CURRENCIES:
                raise InvalidArgument("currency_code must be an ISO 4217 code")
            expense = Expense(expense_id=uuid.uuid4(), group_id=group_id, creator_account_id=account_id,
                              status=ExpenseStatus.ACTIVE.value, create_time=store.now(), version=1)
            _fill(expense, request)
            shares = _shares(expense, request, access)
            await store.open_ledger(session, group_id, request.currency_code)
            session.add(expense)
            await session.flush()
            session.add_all(shares)
            store.book(session, expense, _amounts(shares))
            await session.flush()
            return m.CreateExpenseResponse(expense=_expense(expense, shares, request.currency_code))

        async with self._deps.sessions.begin() as session:
            return await idempotency.run(session, request, m.CreateExpenseResponse, create, group_id=str(group_id))

    async def ListExpenses(self, request, context):
        size, after = paging.read(request.page_size, request.page_token)
        period = [_moment(request, name) for name in ("expense_after", "expense_before")]
        _, group_id, _ = await self._authorize(request, actions_pb2.ACTION_EXPENSE_VIEW)
        async with self._deps.sessions() as session:
            await store.snapshot(session)
            expenses = await store.expense_page(session, group_id, after, size + 1, *period)
            more, expenses = len(expenses) > size, expenses[:size]
            shares, currency = await store.shares_of(session, expenses), await _currency(session, group_id)
        return m.ListExpensesResponse(
            expenses=[_expense(e, shares[e.expense_id], currency) for e in expenses],
            next_page_token=paging.token((expenses[-1].create_time, expenses[-1].expense_id)) if more else "")

    async def GetExpense(self, request, context):
        _, group_id, _ = await self._authorize(request, actions_pb2.ACTION_EXPENSE_VIEW)
        async with self._deps.sessions() as session:
            await store.snapshot(session)
            expense = await store.expense_in(session, group_id, store.parse_id(request.expense_id))
            if expense is None:
                raise _no_expense()
            shares = (await store.shares_of(session, [expense]))[expense.expense_id]
            return m.GetExpenseResponse(expense=_expense(expense, shares, await _currency(session, group_id)))

    async def UpdateExpense(self, request, context):
        account_id, group_id, access = await self._authorize(request, actions_pb2.ACTION_EXPENSE_UPDATE)

        async def change() -> m.UpdateExpenseResponse:
            expense, before, currency = await _own_expense(session, group_id, request.expense_id, account_id)
            if expense.status != ExpenseStatus.ACTIVE:
                raise FailedPrecondition("The expense has been voided")
            if expense.version != request.expected_version:
                raise Conflict("The expense has changed in the meantime", reason="STALE_VERSION")
            if not access.members.issuperset({expense.payer_account_id, *(s.account_id for s in before)}):
                # Decided by Pranesh on 24 December 2026: the debt of somebody who left does not change like this.
                raise FailedPrecondition("Somebody in this expense has left the group. Void it and add a new one")
            store.take_back(session, expense, _amounts(before), expense.version + 1)
            _fill(expense, request)
            expense.version += 1
            shares = _shares(expense, request, access)
            await store.replace_shares(session, expense.expense_id, shares)
            store.book(session, expense, _amounts(shares))
            await session.flush()
            return m.UpdateExpenseResponse(expense=_expense(expense, shares, currency))

        async with self._deps.sessions.begin() as session:
            return await idempotency.run(session, request, m.UpdateExpenseResponse, change, group_id=str(group_id))

    async def VoidExpense(self, request, context):
        """Also for an expense with somebody who has left: it takes back exactly what it booked."""
        account_id, group_id, _ = await self._authorize(request, actions_pb2.ACTION_EXPENSE_UPDATE)
        async with self._deps.sessions.begin() as session:
            expense, shares, currency = await _own_expense(session, group_id, request.expense_id, account_id)
            if expense.status != ExpenseStatus.VOIDED:  # a repeat changes nothing
                store.take_back(session, expense, _amounts(shares), expense.version + 1)
                expense.status, expense.version = ExpenseStatus.VOIDED.value, expense.version + 1
                await session.flush()
            return m.VoidExpenseResponse(expense=_expense(expense, shares, currency))

    # --- Balances -------------------------------------------------------------------------------------

    async def GetBalances(self, request, context):
        currency, balances = await self._balances(request)
        return m.GetBalancesResponse(currency_code=currency, balances=[
            m.Balance(account_id=account, net_minor=net) for account, net in sorted(balances.items())])

    async def GetSimplifiedDebts(self, request, context):
        currency, balances = await self._balances(request)
        return m.GetSimplifiedDebtsResponse(currency_code=currency, debts=[
            m.Debt(debtor_account_id=p.debtor, creditor_account_id=p.creditor, amount_minor=p.amount_minor)
            for p in money.simplify(balances)])

    async def _balances(self, request) -> tuple[str, dict[str, int]]:
        """Of all current members, and of former members who still owe or are owed something."""
        _, group_id, access = await self._authorize(request, actions_pb2.ACTION_EXPENSE_VIEW)
        async with self._deps.sessions() as session:
            await store.snapshot(session)
            found, currency = await store.balances(session, group_id), await _currency(session, group_id)
        return currency, dict.fromkeys(access.members, 0) | {a: n for a, n in found.items() if n or a in access.members}

    # --- Settlements ----------------------------------------------------------------------------------

    async def ProposeSettlement(self, request, context):
        account_id, group_id, _ = await self._authorize(request, actions_pb2.ACTION_SETTLEMENT_PROPOSE)

        async def propose() -> m.ProposeSettlementResponse:
            payer, payee, amount = request.payer_account_id, request.payee_account_id, request.amount_minor
            if not (payer and payee and (payer + payee).isprintable()):
                raise InvalidArgument("payer_account_id and payee_account_id are required")
            if payer == payee:
                raise InvalidArgument("The payer and the payee must be two people")
            if amount <= 0:
                raise InvalidArgument("amount_minor must be positive")
            if account_id not in (payer, payee):
                raise PermissionDenied("You can settle only your own debts")
            ledger = await store.lock_ledger(session, group_id)
            # Without a ledger there is no debt. The same answer for everybody the caller owes nothing, known or not.
            debt = await store.direct_debt(session, group_id, payer, payee) if ledger else 0
            if ledger is None or amount > debt - await store.proposed(session, group_id, payer, payee):
                raise FailedPrecondition("The payer does not owe the payee this much, or it is already in an open proposal")
            settlement = Settlement(
                settlement_id=uuid.uuid4(), group_id=group_id, payer_account_id=payer, payee_account_id=payee,
                amount_minor=amount, status=SettlementStatus.PROPOSED.value, proposer_account_id=account_id,
                create_time=store.now())
            session.add(settlement)
            await session.flush()
            return m.ProposeSettlementResponse(settlement=_settlement(settlement, ledger.currency_code))

        async with self._deps.sessions.begin() as session:
            reply = await idempotency.run(session, request, m.ProposeSettlementResponse, propose, group_id=str(group_id))
        # Only now, so that no name is stored with the idempotency key.
        await self._add_names(account_id, [reply.settlement])
        return reply

    async def ConfirmSettlement(self, request, context):
        def check(account_id: str, settlement: Settlement) -> None:
            if settlement.proposer_account_id == account_id:
                raise PermissionDenied("The other person has to confirm it", reason="SELF_CONFIRMATION")

        return m.ConfirmSettlementResponse(settlement=await self._decide(request, SettlementStatus.CONFIRMED, check))

    async def RejectSettlement(self, request, context):
        def check(account_id: str, settlement: Settlement) -> None:
            if settlement.proposer_account_id == account_id:
                raise PermissionDenied("The other person has to reject it; you can cancel it", reason="SELF_CONFIRMATION")

        return m.RejectSettlementResponse(settlement=await self._decide(request, SettlementStatus.REJECTED, check))

    async def CancelSettlement(self, request, context):
        def check(account_id: str, settlement: Settlement) -> None:
            if settlement.proposer_account_id != account_id:
                raise PermissionDenied("Only the person who proposed it can cancel it; you can reject it")

        return m.CancelSettlementResponse(settlement=await self._decide(request, SettlementStatus.CANCELLED, check))

    async def _decide(self, request, status: SettlementStatus, check: Callable[[str, Settlement], None]) -> m.Settlement:
        account_id, group_id, _ = await self._authorize(request, actions_pb2.ACTION_SETTLEMENT_DECIDE)
        async with self._deps.sessions.begin() as session:
            ledger = await store.lock_ledger(session, group_id)
            settlement = await store.own_settlement(session, group_id, store.parse_id(request.settlement_id), account_id)
            if ledger is None or settlement is None:
                raise NotFound("No such settlement")
            check(account_id, settlement)
            if settlement.status != status:  # a repeat changes nothing
                if settlement.status != SettlementStatus.PROPOSED:
                    raise FailedPrecondition("The settlement has already been decided", reason="SETTLEMENT_NOT_PENDING")
                if status is SettlementStatus.CONFIRMED:
                    # Again: an expense may have been changed or voided since the proposal.
                    debt = await store.direct_debt(
                        session, group_id, settlement.payer_account_id, settlement.payee_account_id)
                    if settlement.amount_minor > debt:
                        raise FailedPrecondition("The debt is now smaller than this settlement. Propose a new one")
                    store.pay(session, settlement)
                settlement.status, settlement.decide_time = status.value, store.now()
                await session.flush()
            reply = _settlement(settlement, ledger.currency_code)
        await self._add_names(account_id, [reply])
        return reply

    async def ListSettlements(self, request, context):
        size, after = paging.read(request.page_size, request.page_token)
        try:
            status = SettlementStatus(m.SettlementStatus.Name(request.status).removeprefix("SETTLEMENT_STATUS_")
                                      ) if request.status else None
        except ValueError:
            raise InvalidArgument("status is not known") from None
        only_of = None
        try:
            account_id, group_id, _ = await self._authorize(request, actions_pb2.ACTION_EXPENSE_VIEW)
        except (PermissionDenied, FailedPrecondition):
            # A former member, or a suspended or closed group: only the settlements of the caller's own debts.
            account_id, group_id, _ = await self._authorize(request, actions_pb2.ACTION_SETTLEMENT_DECIDE)
            only_of = account_id
        async with self._deps.sessions() as session:
            await store.snapshot(session)
            found = await store.settlement_page(session, group_id, after, size + 1, status=status, only_of=only_of)
            currency = await _currency(session, group_id)
        more, found = len(found) > size, found[:size]
        settlements = [_settlement(s, currency) for s in found]
        await self._add_names(account_id, settlements)
        return m.ListSettlementsResponse(
            settlements=settlements,
            next_page_token=paging.token((found[-1].create_time, found[-1].settlement_id)) if more else "")

    async def GetMyObligations(self, request, context):
        """Needs no permission from Group: whoever has a debt may always see it, and this shows nothing else."""
        account_id = current_actor().account_id
        async with self._deps.sessions() as session:
            found = await store.obligations(session, account_id)
            reminded = await store.reminded_since(session, account_id, store.now() - _REMIND_AGAIN)
        names = await self._deps.identity.names(o.counterparty for o in found)
        reply = m.GetMyObligationsResponse(obligations=[
            m.Obligation(group_id=str(o.group_id), currency_code=o.currency_code, counterparty_account_id=o.counterparty,
                         net_minor=o.net_minor, counterparty_display_name=names.get(o.counterparty, "")) for o in found])
        for obligation, o in zip(reply.obligations, found, strict=True):
            last = reminded.get((o.group_id, o.counterparty))
            if last and o.net_minor > 0:
                obligation.next_reminder_time.FromDatetime(last + _REMIND_AGAIN)
        return reply

    async def RemindDebtor(self, request, context):
        account_id, group_id, access = await self._authorize(request, actions_pb2.ACTION_EXPENSE_VIEW)
        debtor = request.debtor_account_id

        async def remind() -> m.RemindDebtorResponse:
            ledger = await store.lock_ledger(session, group_id)  # two requests at once remind once
            if ledger is None or debtor not in access.members or debtor == account_id:
                raise FailedPrecondition("This person is not in the group or owes you nothing")
            # What the debtor says to have paid is not asked for again: it waits for the caller.
            amount = await store.direct_debt(session, group_id, debtor, account_id) - await store.proposed(
                session, group_id, debtor, account_id)
            if amount <= 0:
                raise FailedPrecondition("This person owes you nothing, or their payment waits for your answer")
            last, moment = await session.get(PaymentReminder, (group_id, account_id, debtor)), store.now()
            if last and moment < last.remind_time + _REMIND_AGAIN:
                raise FailedPrecondition("You have reminded this person already", reason="REMINDED_ALREADY")
            # If storing it fails after it was accepted, the next attempt has the same ID and nobody is reminded twice.
            occasion = uuid.uuid5(_REMINDERS, f"{group_id}/{account_id}/{debtor}/{last.remind_time.isoformat() if last else ''}")
            await self._deps.notification.remind(
                str(occasion), str(group_id), account_id, debtor, describe(amount, ledger.currency_code))
            if last:
                last.remind_time = moment
            else:
                session.add(PaymentReminder(group_id=group_id, creditor_account_id=account_id, debtor_account_id=debtor,
                                            remind_time=moment))
            await session.flush()
            return m.RemindDebtorResponse(next_reminder_time=_timestamp(moment + _REMIND_AGAIN))

        async with self._deps.sessions.begin() as session:
            return await idempotency.run(session, request, m.RemindDebtorResponse, remind, group_id=str(group_id))

    async def _add_names(self, account_id: str, settlements: Iterable[m.Settlement]) -> None:
        """The other person's name, in the caller's own settlements only."""
        others = [(s, s.payee_account_id if s.payer_account_id == account_id else s.payer_account_id)
                  for s in settlements if account_id in (s.payer_account_id, s.payee_account_id)]
        names = await self._deps.identity.names(other for _, other in others)
        for settlement, other in others:
            settlement.counterparty_display_name = names.get(other, "")


# --- Reading a request --------------------------------------------------------------------------------


def _moment(request, name: str) -> dt.datetime | None:
    if not request.HasField(name):
        return None
    try:
        return getattr(request, name).ToDatetime(tzinfo=dt.timezone.utc)
    except (ValueError, OverflowError):
        raise InvalidArgument(f"{name} is not valid") from None


def _fill(expense: Expense, request) -> None:
    """The fields that creating and changing an expense have in common."""
    description = unicodedata.normalize("NFC", request.description).strip()
    if not 1 <= len(description) <= DESCRIPTION_LENGTH or not description.isprintable():
        raise InvalidArgument(f"description must be 1 to {DESCRIPTION_LENGTH} printable characters")
    if not 1 <= request.amount_minor <= MAXIMUM_AMOUNT:
        raise InvalidArgument(f"amount_minor must be 1 to {MAXIMUM_AMOUNT}")
    if request.split_method not in _METHODS:
        raise InvalidArgument("split_method is required")
    spent = _moment(request, "expense_time") or store.now()
    if spent < _EARLIEST:
        raise InvalidArgument("expense_time is not valid")
    expense.description, expense.amount_minor, expense.expense_time = description, request.amount_minor, spent
    expense.payer_account_id, expense.split_method = request.payer_account_id, _METHODS[request.split_method].value


def _shares(expense: Expense, request, access: Access) -> list[ExpenseShare]:
    """Who bears how much. Only current members can take part or have paid."""
    accounts = [s.account_id for s in request.shares]
    if not accounts:
        raise InvalidArgument("shares must name at least one person")
    if len(set(accounts)) != len(accounts):
        raise InvalidArgument("shares must name each person once")
    if not access.members.issuperset({expense.payer_account_id, *accounts}):
        raise InvalidArgument("Everybody in an expense must be a member of the group")
    points: dict[str, int] = {}
    try:
        if expense.split_method == SplitMethod.EQUAL:
            amounts = money.split_equal(expense.amount_minor, accounts)
        elif expense.split_method == SplitMethod.EXACT:
            exact = _not_negative({s.account_id: s.amount_minor for s in request.shares})
            amounts = money.split_exact(expense.amount_minor, exact)
        else:
            points = _not_negative({s.account_id: s.basis_points for s in request.shares})
            amounts = money.split_percentage(expense.amount_minor, points)
    except money.SplitMismatch as error:
        raise InvalidArgument(str(error), reason="SPLIT_MISMATCH") from None
    return [ExpenseShare(expense_id=expense.expense_id, account_id=account, amount_minor=amount,
                         basis_points=points.get(account)) for account, amount in amounts.items()]


def _not_negative(parts: dict[str, int]) -> dict[str, int]:
    if min(parts.values()) < 0:
        raise InvalidArgument("A share must not be negative")
    return parts


async def _own_expense(session, group_id: uuid.UUID, expense_id: str, account_id: str
                       ) -> tuple[Expense, list[ExpenseShare], str]:
    """An expense that the caller may change, with the ledger locked."""
    ledger = await store.lock_ledger(session, group_id)
    expense = await store.expense_in(session, group_id, store.parse_id(expense_id)) if ledger else None
    if ledger is None or expense is None:
        raise _no_expense()
    if expense.creator_account_id != account_id:
        raise PermissionDenied("Only the person who added the expense may change it")
    return expense, (await store.shares_of(session, [expense]))[expense.expense_id], ledger.currency_code


async def _currency(session, group_id: uuid.UUID) -> str:
    ledger = await session.get(Ledger, group_id)
    return ledger.currency_code if ledger else ""


def _amounts(shares: Iterable[ExpenseShare]) -> dict[str, int]:
    return {s.account_id: s.amount_minor for s in shares}


def _no_expense() -> ServiceError:
    return NotFound("No such expense")


# --- Answers ------------------------------------------------------------------------------------------


def _timestamp(value: dt.datetime) -> Timestamp:
    result = Timestamp()
    result.FromDatetime(value)
    return result


def _expense(expense: Expense, shares: Iterable[ExpenseShare], currency_code: str) -> m.Expense:
    return m.Expense(
        expense_id=str(expense.expense_id), group_id=str(expense.group_id), description=expense.description,
        payer_account_id=expense.payer_account_id, currency_code=currency_code, amount_minor=expense.amount_minor,
        split_method=f"SPLIT_METHOD_{expense.split_method}",
        shares=[m.Share(account_id=s.account_id, amount_minor=s.amount_minor, basis_points=s.basis_points or 0) for s in shares],
        status=f"EXPENSE_STATUS_{expense.status}", creator_account_id=expense.creator_account_id,
        expense_time=_timestamp(expense.expense_time), create_time=_timestamp(expense.create_time), version=expense.version)


def _settlement(settlement: Settlement, currency_code: str) -> m.Settlement:
    return m.Settlement(
        settlement_id=str(settlement.settlement_id), group_id=str(settlement.group_id),
        payer_account_id=settlement.payer_account_id, payee_account_id=settlement.payee_account_id,
        currency_code=currency_code, amount_minor=settlement.amount_minor,
        status=f"SETTLEMENT_STATUS_{settlement.status}",
        proposer_account_id=settlement.proposer_account_id, create_time=_timestamp(settlement.create_time),
        decide_time=_timestamp(settlement.decide_time) if settlement.decide_time else None)
