# Status: feat/web-required-gaps

Three gaps in the web app, from `feat/redesign-web` at aa68c5b, built on laptop 2. Status values: OPEN, DONE, BLOCKED. DONE means that the tests
passed **against the fakes**. Nothing here was run with the real services.

| Task | Status | What | Evidence (in `apps/web/tests`) |
| --- | --- | --- | --- |
| ADM-15 | DONE against the fakes | Report a member, a photo, an event or the group | `e2e/reports.spec.ts` |

## How it works

### Reports (ADM-15)

- "Report" asks for a reason and, optionally, what happened. It says that administrators see who sent it, and that the group does not see it.
- It is not offered for oneself, for one's own photo or event, or to the owner for their own group.
- After a failure everything typed stays. A second press never sends a second report.
