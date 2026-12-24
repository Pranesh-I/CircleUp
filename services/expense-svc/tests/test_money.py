"""Exact arithmetic (CU-086, CU-087, CU-088). No database, no floating point."""
from __future__ import annotations

import random

import pytest

from expense_svc.money import SplitMismatch, split_equal, split_exact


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
