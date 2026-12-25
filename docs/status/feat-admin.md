# Status: feat/admin (CU-135 to CU-139)

The administration app, [apps/admin](../../apps/admin/README.md). Screens A1 to A13 are those of the
[design](../design/README.md#administration-cu-135-to-cu-139).

Status values: OPEN, DONE.

| Task | Status | What |
| --- | --- | --- |
| CU-135 | DONE against fakes, OPEN with the real services | App, sign-in, protected pages, "you are no administrator", the frame with the menu (A1) |
| CU-136 | DONE against fakes, OPEN with the real services | Rules in force and the rule editor: age, group size, features (A2, A3) |
| CU-137 | DONE against fakes, OPEN with the real services | Photos, storage and calls in the editor, earlier versions, audit log (A4, A5, A6) |
| CU-138 | DONE against fakes, OPEN with the real services | Accounts and groups with search, suspend and reinstate; organizations with members, roles and invitations (A7, A8, A9, A12, A13) |
| CU-139 | DONE against fakes, OPEN with the real services | Reports: list, review, look at or delete the reported photo, resolve or dismiss (A10, A11) |
| CU-140 | OPEN, not part of this work | Tested on 27 December against the real services |

**The fakes do not prove that the real services work.** The fake gateway follows `services/group-svc` and `services/identity-svc`
as read from their code, and checks every request and answer against the OpenAPI document. No real gateway, Cognito or database
was used here.

## Choices to know about

- **The sign-in reuses the web client of Cognito** for the demo. Two addresses must be registered there: the callback
  `http://localhost:3200/auth/callback` **and the sign-out address `http://localhost:3200/`**. Without the second one, signing out
  ends the session here, and then Cognito shows an error page.
- Cookies are called `circleup_admin_session` and `circleup_admin_login`. A test signs in here next to a cookie of the member app.
- The role is read from Identity again for every page, and the services check it again for every request.
- **Switching a feature off** takes one button on the rules page, a reason and a confirmation. The editor has all rules on one page.
- Publishing replaces all rules of a scope. So the app sends everything that is set, not only what was changed.
- **If somebody else published in between**, nothing is overwritten. The page shows who, why and what changed, and keeps the entries. What
  this person did not touch follows the newer version.
- Regions and organizations can only be stricter. Their switch "on" therefore means: nothing is set here.
- Administrators of an organization may not read the wider rules. They see the wider limit only where it follows from what is in force.
- A region is offered as soon as an organization lies in it. Rules of a region without one would reach nobody.
- Photo size and storage are entered in decimal MB and GB (1 MB is 1,000,000 bytes), the length of a call in minutes or as 1:30. Every stored
  value is shown exactly, nothing is rounded.
- Allowing more than 8 people in a call shows a warning, because CircleUp was approved for up to 8. It does not forbid it.
- **The accepted photo types (JPEG, PNG, WebP) cannot be changed here.** The task names size, storage and calls. The app keeps the types as
  they are when it publishes. A version that only changed them says "No value that this app shows".
- Earlier versions can be read, not restored. To go back, enter the old values and publish them.
- The audit log can be narrowed down to one organization or to one person, group or thing.
- An organization's administrator sees the members of the organization, without contacts, and cannot suspend an account. The page says so.
  A group can have members from outside the organization. They appear as "Account 1a2b3c4d", because Identity does not name them.
- A platform administrator who does not administer an organization can invite people to it, rename it and make a member its administrator, with a
  reason. Identity leaves the rest to the organization's own administrators, so the app does not offer it.
- Changing a role or removing a member asks first, but has no reason: the API has no field for one there.
- The list of invitations opens with those that wait for an answer, because Identity returns the oldest first.
- **A reported photo is loaded only when the button is pressed**, and the page says before that this is written to the audit log. A link that
  no longer works is not replaced without asking, because each look is one more entry. When the report is closed, the photo disappears.
- The page shows who reported something. Members are not told what was decided.
- The reports open with the status "Open", newest first. There is no notification of a new report.
- A start page says what the signed-in person administers. The design does not name it.

## Found in the services, not changed

- `CreateRuleRevision` does not know a repeated request. A repeat after a timeout is refused as `STALE_VERSION`. The page then says that
  the newer version is this person's own.
- `GetActiveRules` leaves out the region's rules when a platform administrator asks for an organization that has no rules of its own,
  because Group does not know its region then. The app shows the rules of the region instead.

- **Inviting people to an organization needs the Notification service.** Until it runs, Identity refuses with 503 and stores no invitation. The
  page says that nothing was sent.
- Accounts come oldest first and cannot be sorted: the API has no order to choose. The search finds a part of the name, or a whole address.

- Administrators cannot open a reported event: the API has no way to it. The page says so, and shows only what the member wrote.

## Checks

- Block A1, 25 December 2026, macOS, Node 24: `npm run verify` in full passed. Contract, lint, build with type check, 122 unit tests and
  24 browser tests in Chromium.
- The pages were looked at in light and dark at 1280 and 360 px: nothing too wide, no target under 44 px.
- Block A2, 25 December 2026, same computer: `npm run verify` in full passed, with 134 unit tests and 30 browser tests. The new pages were
  looked at at 1280 px in light and 360 px in dark.
- Block A3, 25 December 2026, same computer: `npm run verify` in full passed, with 154 unit tests and 41 browser tests. The new pages were
  measured at 1280 px in light and 360 px in dark: nothing too wide, no target under 44 px.
- Block A4, 25 December 2026, same computer: `npm run verify` in full passed, with 159 unit tests and 45 browser tests. The new pages were
  measured in the same way as in block A3.
- The CI job `admin-verify` is on `chore/demo-ci-and-phone-gateway` (`428b178`). It runs `npm ci`, installs Chromium and runs
  `npm run verify` with Node 22.18.0. The scripts here fit it. It has not run yet, and Node 22.18 was not tested here.

## Open

- **`STORAGE_ORIGIN` must be set for the demo**, as in the member app, to the address in Media's `CIRCLEUP_S3_PUBLIC_ENDPOINT`. Without it the
  app says that the photo cannot be shown, and everything else works.
- Everything with the real gateway, Cognito and database (CU-140).
- Not tested: other browsers, a screen reader.
