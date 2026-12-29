# Status: docs/demo-and-test-plan

Preparation of the test on 27 December and the review on 28 December 2026, from `release/v1.0.0` at `82a95ad`. Only new files.
Status values: OPEN, DONE, BLOCKED.

| Work | Status | What |
| --- | --- | --- |
| Demo script, no task ID | OPEN: written, never rehearsed | [demo-script.md](../demo/demo-script.md). All phone steps are to confirm |
| Test sheet, no task ID | OPEN: written, nothing run | [test-sheet-27-december.md](../demo/test-sheet-27-december.md) for T-01 to T-11 and CU-140 |
| CU-140 | OPEN: **NOT RUN** | The sheet has 26 steps for it |

## Open

- The mobile app is not in the release, so the phone steps have no button names.
- The repository does not say how to start the admin portal with the real services.
- Neither app can create a report. The admin's report pages need one from the API.
- The full scenarios of T-01 to T-11 are in the architecture PDF, which is not in the repository. The steps were derived from the baseline and
  the business rules.

## Checks, 25 December 2026

- Button names and quoted texts were compared with the source of `apps/web` and `apps/admin`, by a script and, for texts that the apps
  put together, by reading.
- Links between the documents: checked. Every result cell of the test sheet is empty.
- **NOT RUN:** the demo, all steps of the test sheet, and the suites of the apps and services. No code was changed.
