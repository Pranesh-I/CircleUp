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
| CU-048 | OPEN | |
| CU-049 | OPEN | |
| CU-050 | OPEN | |
| CU-051 | OPEN | Needs approval to add code to the frozen `packages/circleup-db` |
| CU-052 | OPEN | Needs approval to add code to the frozen `packages/circleup-events` |

## Acceptance criteria

### CU-047: MVP web journey

"Run MVP web journey: sign-in, activate, create group, share link, accept invite and enforce capacity/age."

1. An invited person signs in and activates an account in the web app.
2. The owner creates a group and an invitation link. A new person opens it, registers, joins, and both are members.
3. Age: under 18 is refused. The limit is exact: 18 today may register, 18 tomorrow may not.
4. Capacity: a group admits 20 people including the owner. When two want the last seat, one gets it, and the
   web app tells the other that the group is full.
5. Everything runs against the real services. Only Cognito is a stand-in.
