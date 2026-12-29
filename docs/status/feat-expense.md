# Status: feat/expense (Wave 3, Track A)

Tasks CU-085 to CU-090, from `release/v1.0.0` at bfb6e65. Status values: OPEN, DONE, BLOCKED. DONE means every criterion was met
and its tests ran and passed. The tests use mTLS and real PostgreSQL. Group is a fake that answers with Group's own role table,
and the real Group service in `test_with_group.py`. Identity is a fake.

| Task | Status | Evidence (in `services/expense-svc/tests`) |
| --- | --- | --- |
| CU-085 | DONE | `test_models.py`, `test_app.py`; the shared test in `packages/circleup-db` upgrades, downgrades and compares migration `0003` with the models. Only the creator changes or voids: `test_expenses.py` |
| CU-086 | DONE | `test_money.py`, `test_expenses.py` |
| CU-087 | DONE | `test_money.py`, `test_expenses.py` |
| CU-088 | DONE | `test_money.py`, `test_settlements.py` |
| CU-089 | DONE | `test_settlements.py`, `test_ledger.py` |
| CU-090 | DONE | `test_ledger.py`, `test_with_group.py` |

## How it works

1. **Ledger.** One row says "debtor owes creditor this much more" and is both sides of the booking, so the ledger sums to zero by
   construction. Rows are only added. A correction is a row in the opposite direction. The database refuses to book the same
   version of an expense, or the same settlement, twice.
2. **Balances are never stored.** They are sums over the ledger, read at one moment.
3. **Locking.** Every change locks the group's ledger row, so simultaneous requests are decided one after the other.
4. **Repeated requests.** `CreateExpense` and `ProposeSettlement` store their key and answer in the same transaction as the change.
   `UpdateExpense` does so if a key is sent. Repeating a void, a confirmation, a rejection or a cancellation changes nothing.
5. **Settlements** record a payment made elsewhere. No money moves. The debt is checked when a settlement is proposed, less what is
   already in open proposals, and again when it is confirmed.

### Rounding

All amounts are 64-bit integers in minor units. No floating point is used.

- **Equal:** everybody gets the amount divided by the number of people, rounded down. The units that are left go, one each, to
  the lowest account IDs. INR 100.00 among three is 33.34, 33.33 and 33.33.
- **Percentage:** integer basis points that total 10,000. Every share is rounded down. The units that are left go, one each, to the
  shares that lost the largest fraction; on a tie, to the lower account ID.
- **Exact:** the shares must add up to the amount, otherwise `SPLIT_MISMATCH`.

The order in which the app names people makes no difference.

## Decisions by Pranesh, 24 December 2026

- **Only direct debts are settled:** at most what one person owes the other from shared expenses and earlier settlements. The
  simplified list is a suggestion, so a suggested payment between two people without a direct debt cannot be recorded.
- **An expense with somebody who has left** can be voided by its creator, but not changed. If the former member had already
  settled, the void leaves them a claim, which they still see and can settle.

## Choices to confirm

- An expense is at most 1,000,000,000,000 minor units. Its description has 1 to 200 printable characters.
- The group's currency stays fixed when all its expenses are voided.
- If the expenses feature is switched off or the group is suspended or closed, a person still sees and settles their own debts,
  and `ListSettlements` shows only their own settlements.
- If Identity does not answer, the other person's name is left empty and the request still succeeds.

## Open points

- **Account deletion** has no tracker task. Expense does not yet read `AccountDeleted`, so it does not replace the account with a
  pseudonymous reference, cancel its open proposals or delete its idempotency keys.
- **Idempotency keys** are kept for ever until the period is decided.
- **Notices** about changed expenses and settlements are not sent. The contract has kinds for them, but no task asks for it.
- The web app has no pages for expenses.

## Checks on 24 December 2026, on aa4dffd

- **Expense:** all 115 tests passed in one run.
- **Full suite, with Redis and storage:** every target passed except Identity, where 1 of 160 tests failed:
  `test_batch_of_500_is_fast_and_in_order` had a median of 0.534 s, and its limit is 0.5 s. This branch changes nothing in Identity
  or the shared packages. All 160 Identity tests passed when run again alone, with a median of 0.285 s. The likely cause is the load
  on the computer, but that is not proven.
- **Contracts, secrets, deps:** passed. **Lint, types:** passed on the same code before the full suite.
