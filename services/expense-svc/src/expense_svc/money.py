"""Exact arithmetic on integer minor units: splitting an amount.

Pure functions without I/O and without floating point. Every order used here is by account ID, so the same
request always gives the same shares, whatever the order in which the client names the people.
"""
from __future__ import annotations

from collections.abc import Mapping, Sequence


class SplitMismatch(ValueError):
    """The parts do not add up to the whole."""


def split_equal(total: int, accounts: Sequence[str]) -> dict[str, int]:
    """The remainder goes, one unit each, to the first accounts in order of their IDs."""
    quotient, remainder = divmod(total, len(accounts))
    return {account: quotient + (index < remainder) for index, account in enumerate(sorted(accounts))}


def split_exact(total: int, amounts: Mapping[str, int]) -> dict[str, int]:
    if sum(amounts.values()) != total:
        raise SplitMismatch("The shares must add up to the amount of the expense")
    return dict(sorted(amounts.items()))
