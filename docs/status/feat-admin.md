# Status: feat/admin (CU-135 to CU-139)

The administration app, [apps/admin](../../apps/admin/README.md). Screens A1 to A13 are those of the
[design](../design/README.md#administration-cu-135-to-cu-139).

Status values: OPEN, DONE.

| Task | Status | What |
| --- | --- | --- |
| CU-135 | DONE against fakes, OPEN with the real services | App, sign-in, protected pages, "you are no administrator", the frame with the menu (A1) |
| CU-136 | OPEN | Rules in force and the rule editor: age, group size, features (A2, A3) |
| CU-137 | OPEN | Photos, storage and calls in the editor, earlier versions, audit log (A4, A5, A6) |
| CU-138 | OPEN | Accounts, groups and organizations (A7, A8, A9, A12, A13) |
| CU-139 | OPEN | Reports (A10, A11) |
| CU-140 | OPEN, not part of this work | Tested on 27 December against the real services |

**The fakes do not prove that the real services work.** The fake gateway follows `services/group-svc` and `services/identity-svc`
as read from their code, and checks every request and answer against the OpenAPI document. No real gateway, Cognito or database
was used here.
