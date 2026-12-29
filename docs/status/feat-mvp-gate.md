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
| CU-050 | DONE | [Demo with two real accounts](#cu-050-mvp-checkpoint) on 23 December 2026. The official review is on 28 December |
| CU-051 | DONE | `node scripts/test/run.mjs packages/circleup-db -- -k idempotency`: 15 of 15 passed on 23 December 2026. The shared-library addition was approved. No service uses it before CU-085 |
| CU-052 | DONE | `node scripts/test/run.mjs packages/circleup-events`: 46 of 46 passed, 18 of them new. `node tests/e2e/events/run.mjs`: dead letters on the real broker, 5 of 5 checks passed. The shared-library addition was approved. No service uses jobs or cleanup yet |

## Test outcomes

| When | What | Result |
| --- | --- | --- |
| 23 December 2026 | MVP journey, first run (CU-047) | 16 of 16 passed, 290 seconds |
| 23 December 2026 | MVP journey with the authorization checks (CU-048) | 17 of 17 passed, 249 seconds |
| 23 December 2026 | Real Cognito sign-in and sign-out through the web app | Passed; see [feat-web.md](feat-web.md#real-cognito-sign-in-cu-042) |
| 23 December 2026 | Full Python suite with CU-051 and CU-052 | 669 of 669 passed in 8 targets |
| 23 December 2026 | Dead letters on the real broker (CU-052) | 5 of 5 passed. The first run failed: RabbitMQ does not let a service even count its own dead messages, so the alert was built differently |
| 23 December 2026 | Lint, types, contracts, secrets, dependencies | Passed |
| 23 December 2026 | Web `npm run verify` on this computer | Lint, unit tests, build and contract passed. **Browser tests: 29 of 31**; a repeat of `groups.spec.ts` alone: 2 of 7. **Root cause not confirmed**, see below |
| 23 December 2026 | MVP journey again, with CU-051 and CU-052 in the services | 17 of 17 passed |

**Local browser failures.** The seven failed runs were all in `groups.spec.ts`: page loads, clicks or fields exceeded the test's
90 seconds, or the page showed "Something went wrong". The server log has requests to the in-memory fake API that
exceeded the app's 10 seconds (`gateway_unreachable`, `timedOut`). `apps/web` is unchanged since `1ab7ca5`, but its
packages had just been reinstalled from the lockfile. All processors were busy when measured shortly after the failures. That fits an
overloaded computer but does not prove it: the load during the failures was not measured, and the tests were not
repeated on an idle computer. No test or time limit was changed.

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

This was not tried literally from an empty checkout on another computer. The journey script and CI run the
same steps, and the last one, building and starting the web app, was done as written.

### CU-050: MVP checkpoint

"Internal core MVP checkpoint: verify login and group demo; document gaps (official review 28 Dec)."

1. A real person signs in through Cognito and creates a group. **Met.**
2. A second registered person joins through an invitation link; owner and member have the right permissions. **Met.**
3. The services report no error, and the database agrees. **Met.**
4. The gaps are documented. **Met:** below and in the [runbook](../runbooks/mvp-local.md).

Evidence: Pranesh did the demo on the development stack, and the Identity chat checked it, including permissions. Checked again
for this record, read-only: group `ac29f31b-76ce-4276-abbf-a4ef73195c59` ("Sokers") is active with two active members and one accepted
invitation; the gateway logged one registration, one created group and one accepted invitation; Identity and Group logged no
errors. Two further invitations of the group are still pending. They expire after 7 days and cannot be withdrawn before CU-055.

During the demo the web app logged two failed calls to Cognito. They are open defects, see [below](#open-defects-cognito-calls).

### CU-051: idempotency keys

From the [implementation requirements](../requirements/implementation-requirements.md#wave-1-gate-cu-047-to-cu-052);
tests in `packages/circleup-db/tests/test_idempotency.py`.

1. One unique row per account, operation, group and key, with a hash of the request and the result.
2. The same request returns the same result and changes nothing.
3. A different request is refused with `IDEMPOTENCY_KEY_REUSED`, which the gateway answers with 409.
4. Of several calls at once, one executes and all get its result. If it fails, a waiting one executes.
5. A failed attempt stores nothing, even if the service catches the error and commits.
6. The outbox and inbox exist since CU-016 and are unchanged.

### CU-052: timed jobs and failed events

Tests in `packages/circleup-events/tests/test_jobs.py` and `tests/e2e/events`.

1. A timed job is a database row that commits with its change. A lock gives it to one runner.
2. A failed job is undone and retried with growing delays, up to one hour. It is never given up.
3. A crash of the service or its database connection neither loses nor repeats a job's database changes.
4. An alert for dead-letter queues: an error in the log for each message, and a check that fails while a queue has messages.
5. A tool sends their messages again. They keep their sender and are applied once.
6. Old sent events are deleted; unsent ones never.

**Limits.** No service uses 1, 2, 3 or 6 yet: they need a migration in the service and, for deletion, a decided period. Nothing
runs the check of 4 automatically until CU-153. A job that calls another service must send its ID as the idempotency key.

## Decisions to confirm

| Decision | Value now |
| --- | --- |
| Invitation lifetime | 7 days. The requirements give no value, so there is no conflict |
| Contact verification code | 10 minutes. The same |
| Keeping idempotency keys, sent events and finished jobs | For ever, until a period is decided. Identity's events must stay longer than the 30 days of an account deletion |

## Open defects: Cognito calls

Both are **unresolved**. For WEB-2, bounded retries and safe logging exist since
[feat-identity-contact-matching](feat-identity-contact-matching.md), but its cause is not known and nothing was verified at the real
Cognito yet. They were found in the web app's log of 23 December 2026, on the real Cognito.

| | WEB-1: sign-in timed out | WEB-2: token not revoked at sign-out |
| --- | --- | --- |
| Log | 16:03:57 IST: `login_failed`, `unavailable`, `OAUTH_TIMEOUT` | 16:10:23 IST: `token_revocation_failed`, without an error code |
| Effect | The person sees that sign-in is unavailable and must try again | The web app's own session is gone, but the refresh token stays valid at Cognito until it expires. The person is not told |
| Severity | Medium: a sign-in failed | Medium, security: it matters if the token was stolen before |
| Known | The web app waits 10 seconds for Cognito (`apps/web/src/server/oidc.ts`). Which of its calls timed out is not logged | `revoke` is a best effort, tried once and never repeated. The log has only a code, and this error had none |
| Not known | The cause. Heavy tests ran on the same computer at both times. That is a possible cause, not a confirmed one | The same |
| To do | Log which call failed and how long it took. Repeat on an idle computer, then decide on a retry | Log the kind of error without the token. Decide whether to repeat the revocation, and shorten the refresh token's lifetime if not |

## Known defects and follow-ups

Not part of the Gate tasks. None stops the MVP journey.

| Item | Where |
| --- | --- |
| OPEN-21: services verify the signed user since CU-029, but the gate stays until somebody independent has verified it | Before public launch |
| `DeleteMyAccount` is not built, and no tracker task covers it | Identity and all services |
| Group invitations cannot be listed or withdrawn | CU-055 |
| Group cannot check that an address belongs to the caller, so email and phone invitations are not built | CU-054; needs a protobuf change |
| Codes and notices are not delivered until Notification exists | CU-092 |
| A cancelled call is logged as `grpc_code: OK` | `circleup_grpc/interceptors.py`, frozen |
| The log format drops fields it does not know, so the event ID and error type of older event messages are missing | `circleup_grpc/observability.py`, frozen |
| `scripts/db/new-revision.mjs` failed: it did not find `circleup_events` | Fixed in [feat-identity-contact-matching](feat-identity-contact-matching.md) |
| The web app has no container image of its own, and its sessions are lost when it restarts | Before deployment |
| CU-053 (private data TLS and ACLs) is in no planned track | Before Location uses Redis |
| Failures with unknown cause: two from before the merge and the local browser failures, all described above | |
| No independent review of any part | Before public launch |

The prompts for the next wave are in [wave-2-prompts.md](wave-2-prompts.md).
