# Status: feat/mvp-gate (Wave 1 gate)

Tasks CU-047 to CU-052, on `release/v1.0.0` at `1ab7ca5` (Identity, Group and Web merged). The task names come
from the tracker; it has no acceptance criteria. For CU-051 and CU-052 the
[implementation requirements](../requirements/implementation-requirements.md#wave-1-gate-cu-047-to-cu-052) apply.
The other criteria below were derived from the task names and the
[business rules](../requirements/business-rules-v1.md).

Status values: OPEN, DONE, BLOCKED. DONE means every criterion was met and its tests ran and passed.

| Task | Status | Evidence |
| --- | --- | --- |
| CU-047 | DONE | `node tests/e2e/mvp/run.mjs`: 16 of 16 checks passed on 23 December 2026 |
| CU-048 | DONE | The same run with the check `CU-048`: 17 of 17 passed on 23 December 2026. No blocker was found, so nothing was repaired |
| CU-049 | DONE | [Launch guide and runbook](../runbooks/mvp-local.md) with screenshots and the missing features; outcomes are below |
| CU-050 | OPEN | |
| CU-051 | DONE | `node scripts/test/run.mjs packages/circleup-db -- -k idempotency`: 15 of 15 passed on 23 December 2026. The shared-library addition was approved. No service uses it before CU-085 |
| CU-052 | DONE | `node scripts/test/run.mjs packages/circleup-events`: 46 of 46 passed, 18 of them new. `node tests/e2e/events/run.mjs`: dead letters on the real broker, 5 of 5 checks passed. The shared-library addition was approved. No service uses jobs or cleanup yet |

## Test outcomes

| When | What | Result |
| --- | --- | --- |
| 23 December 2026 | MVP journey, first run (CU-047) | 16 of 16 passed, 290 seconds |
| 23 December 2026 | MVP journey with the authorization checks (CU-048) | 17 of 17 passed, 249 seconds |
| 23 December 2026 | Real Cognito sign-in and sign-out through the web app | Passed; see [feat-web.md](feat-web.md#real-cognito-sign-in-cu-042) |

Failures before the merge whose cause is still unknown: the browser once could not load the stand-in's sign-in page,
and `test_one_person_with_many_links_joins_once` failed once. Neither has come back.

## Acceptance criteria

### CU-047: MVP web journey

"Run MVP web journey: sign-in, activate, create group, share link, accept invite and enforce capacity/age."

1. An invited person signs in and activates an account in the web app.
2. The owner creates a group and an invitation link. A new person opens it, registers, joins, and both are members.
3. Age: under 18 is refused. The limit is exact: 18 today may register, 18 tomorrow may not.
4. Capacity: a group admits 20 people including the owner. When two want the last seat, one gets it, and the
   web app tells the other that the group is full.
5. Everything runs against the real services. Only Cognito is a stand-in.

### CU-048: blockers and negative security checks

"Repair MVP integration blockers and run negative security/authorization smoke tests."

1. No defect stops the MVP journey.
2. The gateway refuses tokens that are missing, malformed, expired, signed with another key, or meant for another
   client or issuer, and ignores a user named in internal headers.
3. The web app refuses a write from another origin or without the session's token, and does not forward administration.
4. Strangers, ordinary members and unregistered people are refused what is not theirs: 17 attempts on groups,
   organizations and administration, each answered with 403 or 404 and none with a change.
5. A removed member and a suspended person lose access with their next request. A used cookie is worthless after sign-out.

Which service may call which method, forged principals and foreign certificates are covered by the unit tests
(`services/identity-svc/tests/test_access.py`, `packages/circleup-grpc/tests`).

### CU-049: launch guide

"Document MVP local launch, runbook, screenshots, test outcomes and known missing features."

1. A developer can start the MVP from an empty checkout with the guide.
2. The guide says how to check, trace and stop the system, and what common failures mean.
3. Screenshots of every step of the journey, without real people.
4. Test outcomes, also failures, and the missing features are written down.
