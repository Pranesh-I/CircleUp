# Status: feat/web-form-layout

| Task | Status | What |
| --- | --- | --- |
| CU-115, CU-116 | Done when the checks are green | New layout of "Add an expense", "Change an expense", "Plan an event" and "Change an event": two cards beside each other on a wide screen, the few choices as buttons, a large amount |
| CU-115 (EXP-2) | Done when the checks are green | Every person's share appears while typing. The rounding is the same as in `services/expense-svc/src/expense_svc/money.py`, with the same test cases |

- With percentages, the shares appear as soon as they add up to 100%. Before that they are not certain.
- The test "the owner starts, and cancels, somebody else's event" now declines the call that it starts. The call rings for everybody, so its box could cover the page.
- On the Windows laptop, all requests of the test server can stop for 20 seconds at once, most likely because of the antivirus. Then a browser test can fail there. CI is not affected.
- Not in the design's place: the forms keep their own pages, instead of lying beside the lists.
