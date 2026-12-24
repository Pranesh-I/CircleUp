"""Exact arithmetic on integer minor units: splitting an amount and simplifying debts.

Pure functions without I/O and without floating point. Every order used here is by account ID, so the same
request always gives the same shares, whatever the order in which the client names the people.
"""
from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import NamedTuple

#: Percentages are integer basis points: 100% is 10000.
WHOLE = 10_000


class SplitMismatch(ValueError):
    """The parts do not add up to the whole."""


class Payment(NamedTuple):
    debtor: str
    creditor: str
    amount_minor: int


def split_equal(total: int, accounts: Sequence[str]) -> dict[str, int]:
    """The remainder goes, one unit each, to the first accounts in order of their IDs."""
    quotient, remainder = divmod(total, len(accounts))
    return {account: quotient + (index < remainder) for index, account in enumerate(sorted(accounts))}


def split_exact(total: int, amounts: Mapping[str, int]) -> dict[str, int]:
    if sum(amounts.values()) != total:
        raise SplitMismatch("The shares must add up to the amount of the expense")
    return dict(sorted(amounts.items()))


def split_percentage(total: int, basis_points: Mapping[str, int]) -> dict[str, int]:
    """Largest remainder: round every share down, then give the units that are left, one each, to the shares that
    lost the largest fraction. On a tie, the lower account ID comes first.
    """
    if sum(basis_points.values()) != WHOLE:
        raise SplitMismatch("The percentages must add up to 100")
    parts = {account: divmod(total * points, WHOLE) for account, points in basis_points.items()}
    left = total - sum(share for share, _ in parts.values())
    lucky = set(sorted(parts, key=lambda account: (-parts[account][1], account))[:left])
    return {account: parts[account][0] + (account in lucky) for account in sorted(parts)}


def simplify(balances: Mapping[str, int]) -> list[Payment]:
    """Payments that bring every balance to zero: at most one fewer than there are people with a balance.

    The largest creditor and the largest debtor are matched first; on a tie, the lower account ID. A suggestion
    only: it changes nothing in the ledger.
    """
    if sum(balances.values()):
        raise ValueError("balances must sum to zero")
    creditors = sorted(((-net, account) for account, net in balances.items() if net > 0))
    debtors = sorted(((net, account) for account, net in balances.items() if net < 0))
    payments: list[Payment] = []
    # Both hold negative amounts, so that sorting puts the largest first.
    while creditors:
        (credit, creditor), (debt, debtor) = creditors[0], debtors[0]
        amount = min(-credit, -debt)
        payments.append(Payment(debtor, creditor, amount))
        for people, left, account in ((creditors, credit + amount, creditor), (debtors, debt + amount, debtor)):
            if left:
                people[0] = (left, account)
            else:
                people.pop(0)
    return payments
