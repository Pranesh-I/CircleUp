"""Exact arithmetic (CU-086, CU-087, CU-088). No database, no floating point."""
from __future__ import annotations

import random
from fractions import Fraction

import pytest

from expense_svc.money import WHOLE, SplitMismatch, simplify, split_equal, split_exact, split_percentage


def test_the_example_of_the_architecture():
    """INR 100 among three: 3334, 3333 and 3333 paise."""
    assert split_equal(10_000, ["c", "a", "b"]) == {"a": 3334, "b": 3333, "c": 3333}


def test_an_equal_split_is_exact_fair_and_does_not_depend_on_the_order():
    dice = random.Random(86)
    for _ in range(2_000):
        people, total = [f"p{n:02}" for n in range(dice.randint(1, 20))], dice.randint(1, 10**12)
        shares = split_equal(total, people)
        assert sum(shares.values()) == total and max(shares.values()) - min(shares.values()) <= 1
        dice.shuffle(people)
        assert split_equal(total, people) == shares


def test_less_than_one_unit_each():
    assert split_equal(1, ["b", "a", "c"]) == {"a": 1, "b": 0, "c": 0}


def test_exact_amounts_must_add_up():
    assert split_exact(10, {"b": 7, "a": 3}) == {"a": 3, "b": 7}
    for total in (9, 11):
        with pytest.raises(SplitMismatch):
            split_exact(total, {"b": 7, "a": 3})


@pytest.mark.parametrize(("total", "points", "expected"), [
    (100, {"a": 3333, "b": 3333, "c": 3334}, {"a": 33, "b": 33, "c": 34}),
    (1, {"a": 5000, "b": 5000}, {"a": 1, "b": 0}),  # a tie: the lower ID
    (10, {"a": 1000, "b": 2500, "c": 6500}, {"a": 1, "b": 3, "c": 6}),  # b and c tie at a half
    (5, {"a": 3000, "b": 7000}, {"a": 2, "b": 3}),
    (7, {"a": 0, "b": 10_000}, {"a": 0, "b": 7}),
])
def test_the_largest_remainder_gets_what_is_left(total, points, expected):
    assert split_percentage(total, points) == expected


@pytest.mark.parametrize("points", [{"a": 9_999}, {"a": 5_000, "b": 5_001}, {"a": 0}])
def test_percentages_must_add_up_to_100(points):
    with pytest.raises(SplitMismatch):
        split_percentage(100, points)


def test_a_percentage_split_is_exact_stable_and_less_than_one_unit_off():
    dice = random.Random(87)
    for _ in range(2_000):
        people = [f"p{n:02}" for n in range(dice.randint(1, 20))]
        cuts = sorted(dice.randint(0, WHOLE) for _ in people[1:])
        points = {p: high - low for p, low, high in zip(people, [0, *cuts], [*cuts, WHOLE], strict=True)}
        total = dice.choice([1, 2, 99, 101, dice.randint(1, 10**12)])
        shares = split_percentage(total, points)
        assert sum(shares.values()) == total
        assert all(abs(shares[p] - Fraction(total * points[p], WHOLE)) < 1 for p in people)
        dice.shuffle(people)
        assert split_percentage(total, {p: points[p] for p in people}) == shares


def test_simplified_debts_settle_everything_with_few_payments():
    dice = random.Random(88)
    for _ in range(1_000):
        balances = {f"p{n:02}": dice.randint(-10**9, 10**9) for n in range(dice.randint(1, 19))}
        balances["q"] = -sum(balances.values())
        payments, left = simplify(balances), dict(balances)
        for debtor, creditor, amount in payments:
            assert amount > 0 and balances[debtor] < 0 < balances[creditor]
            left[debtor] += amount
            left[creditor] -= amount
        assert not any(left.values())
        assert len(payments) <= max(0, sum(1 for n in balances.values() if n) - 1)
        assert simplify(dict(reversed(balances.items()))) == payments


def test_simplified_debts_of_a_chain_and_of_nothing():
    assert simplify({"a": -10, "b": 0, "c": 10}) == [("a", "c", 10)]
    assert simplify({}) == simplify({"a": 0}) == []
    with pytest.raises(ValueError, match="sum to zero"):
        simplify({"a": 1})
