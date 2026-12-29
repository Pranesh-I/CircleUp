# Status: feat/web-expenses (Wave 4, Track D, PR 2)

Task CU-115, with `release/v1.0.0` at 5b6dd2d (PR #25 and PR #27) merged in. Status values: OPEN, DONE, BLOCKED. DONE means every criterion below
was met and its tests ran and passed **against the fakes**. The criteria were written for this track, because the repository defines
none per task. They derive from the [business rules](../requirements/business-rules-v1.md), the [API contracts](../api-contracts.md),
the [status file of Expense](feat-expense.md) and its code.

**The fakes do not prove that the real services work.** They check every request and response against the frozen OpenAPI document and
follow the rules of Expense as read from its code. Nothing here has run against the real gateway or Expense. The coordination chat
tests that later.

| Task | Status | Evidence (in `apps/web/tests`) |
| --- | --- | --- |
| CU-115 | DONE | `e2e/expenses.spec.ts`, `e2e/slow-start.spec.ts`, `unit/money.test.ts` |

On 25 December 2026, after that merge, on macOS with Node 24: `npm run verify` passed in full (contract, lint, unit, build with type check, browser
tests in Chromium). Other browsers, screen readers and real phones were not tested.

## How it works

- **Amounts** are whole numbers of the currency's smallest unit (`bigint`), and strings on the way to the API. A unit test compares the
  list of currencies and decimals with the one in Expense. Commas are refused, because `1,00` and `1,000` mean different things
  in different countries.
- **The server divides.** The form checks only that the shares add up. Who gets the odd unit is shown after saving.
- **Only direct debts have a button.** The simplified list is labelled as a suggestion and has none.
- **"Debts" in the header** lists one's own debts in all groups. It is the only way to them for somebody who has left a group, because
  the group's pages are closed to them. They then see "A group you are no longer in", not its name.
- **A recorded payment changes no debt** until the other person confirms it. The amount offered leaves out what already waits for an answer.
- **The list of open payments is read separately from the debts,** so a payment for a debt that has disappeared can still be rejected.
- **The form is locked until the page's JavaScript runs.** Found after merging PR #27: a currency chosen before that was shown, but
  the expense was saved in INR, which also fixed the group's currency. `slow-start.spec.ts` now covers this form.

## Known limits

- A date without a time is sent as 12:00 UTC, and days are shown in UTC.
- Two people with the same display name in one group look the same in the form. An identifier is shown only for a missing name.
- "Debts" makes two requests for each group with a debt.
- **A former member may miss a payment that waits for an answer.** "Debts" finds groups through open debts only. If the expense behind a
  debt is voided after the payment was recorded, the debt is gone, and with it the group. The web app cannot find it: `GET /v1/me/obligations`
  leaves it out, `GET /v1/groups` has only current groups, the list of payments needs the group's ID, and Expense sends no notifications.
  Current members see the payment on the group's expenses page. A solution needs the API, for example the caller's open payments in all
  groups, or obligations that include them.
- There is no search, no export and no receipt photo: no task asks for them.

## Acceptance criteria

1. Members see a paged list of expenses, everybody's balance, and their own direct debts. Empty, suspended and switched-off states are explained.
2. A member adds an expense split equally, by amount or by percentage. The first one fixes the currency. The currency's own number of
   decimals applies, and no floating point is used. Errors are shown at the field, with what is left to divide.
3. Only the creator can change or void an expense. One with a former member can be voided, not changed, and the page says so. A change
   made elsewhere in the meantime is not overwritten.
4. Either person records a payment, up to the direct debt. The other confirms or rejects it. The one who recorded it can withdraw it.
5. A former member still sees and settles their own debts, and nothing else of the group.
6. A lost answer or a double click never adds an expense or a payment twice.
7. The pages fit a phone 360 pixels wide, and every control has a label.
