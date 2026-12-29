# Wave 1 follow-up tasks

What is still open after #11 (Identity), #9 (Group), #10 (Web) and #13 (Gate, CU-047 to CU-052) were merged on
23 December 2026. Rows without a task ID are not in the tracker. Nothing here has been started. Details of the Gate are in
[feat-mvp-gate.md](feat-mvp-gate.md).

## Decisions needed

| Subject | Question |
| --- | --- |
| Group invitations by email or phone (CU-054) | How does Group check that an address belongs to the caller? The frozen contract has no way |
| Redis for Location (CU-069 to CU-074) | Compose gives Location no Redis settings and has no `location-worker`. Who adds them, and when? |
| S3 for Media (CU-077) | Which local emulator? Compose has none, and there are no S3 credentials |
| CU-053, private data TLS and ACLs | It is in no planned track. Redis has one shared password and no TLS |
| Lifetimes | Are 7 days for invitations and 10 minutes for contact codes right? They are defaults that nobody decided |
| Retention | How long are idempotency keys, sent events and finished jobs kept? Until this is decided, nothing deletes them |
| OPEN-21 | Internal methods that name an account trust the calling service. Must be settled before launch |
| Independent review | Nobody except Claude Code has reviewed #9, #10, #11 and #13 |

The first six are the ones to decide before Wave 2; proposals are in [wave-2-prompts.md](wave-2-prompts.md#decide-first).

## Features that are missing

| Task | What |
| --- | --- |
| CU-091 onwards | Notification. Until then, API invitations and contact codes answer 503; the operator command creates invitations |
| No task | `CreateGroup` does not use the idempotency storage that CU-051 built. Until it does, a retry after a lost answer can create a second group. Expense is the first planned user (CU-085) |
| CU-056, CU-062 and later | No service uses the timed jobs of CU-052 yet. Each needs a migration first |
| CU-153 | Nothing runs the dead-letter check of CU-052 (`scripts/infra/dead-letters.mjs`) by itself |
| CU-056 | End calls and sharing when a member is removed or leaves |
| CU-062 | End calls and sharing when an account is suspended |
| CU-055 | `ListGroupInvitations`, `RevokeInvitation` and `ListMyInvitations` in Group. They answer 501, so a link cannot be withdrawn. The task name says revoke and resend, not list |
| No task | `DeleteMyAccount`. It needs the erasure reports of all services |
| CU-061 | Consumer for `group-svc.audit.recorded`, which the audit log needs. The first audit event waits in the queue |
| No task | A container and Compose entry for the web app, and a session store that survives a restart |

## Defects and tests

| Where | What |
| --- | --- |
| `circleup_grpc/interceptors.py` (shared) | A call that the caller cancels is logged with `grpc_code` `OK`. Only the log is wrong |
| **WEB-1**, unresolved | A real Cognito sign-in timed out on 23 December 2026 (`OAUTH_TIMEOUT`). Cause unknown |
| **WEB-2**, unresolved, security | A token could not be revoked at sign-out on 23 December 2026. It stays valid at Cognito until it expires. Cause unknown. For both see [feat-mvp-gate.md](feat-mvp-gate.md#open-defects-cognito-calls) |
| `circleup_grpc/observability.py` (shared) | The log format drops fields it does not know, so older event messages lack the event ID and error type |
| `scripts/db/new-revision.mjs` (shared) | Fails for every service, because it does not find `circleup_events` |
| `test_one_person_with_many_links_joins_once` | Failed once on an overloaded computer, never since. Cause unknown |
| Web browser tests | Requests froze for 10 seconds once, and the test sign-in page did not load once. Both passed when repeated. During the Gate, 2 of 31 failed on the development computer, then 5 of 7 in a repeat of `groups.spec.ts`. All pass in CI. Cause not confirmed |
| Web sign-in | Refreshing an expired token has not been tested with the real Cognito |
| `tests/e2e/mvp`, `tests/e2e/events` | In the repository since the Gate, but CI does not run them |
| Launch guide `docs/runbooks/mvp-local.md` | Not tried from an empty checkout on another computer |
| `identity_svc/cognito.py` | Waits at most 3 seconds for Cognito. One of 13 tries on the development computer timed out during a short network delay. Until Identity has loaded the keys after a restart, a sign-in at such a moment answers 503; trying again works |
| Gateway `/readyz` | Answered 503 once on 23 December 2026 (20:15 IST), because `group-svc` was not ready, about 2 minutes after its container was replaced. 24 of 24 later tries were 200. Cause not confirmed |

## After the remaining features, if time permits

- CU-040 has a small margin on an overloaded computer: 0.89 s at worst, against a limit of 1 s. The branch
  `experiment/debian-images` would allow a faster protobuf. It is paused, not built and not measured.

## Development stack after the Wave 1 merge

Updated on 23 December 2026 to release commit `1ab7ca5`, on Alpine. Checked on the running stack:

| Check | Result |
| --- | --- |
| Code | Every Python file of the eight services, the gateway and the shared packages equals `1ab7ca5` |
| Health | 9 application containers, PostgreSQL, Redis and RabbitMQ healthy; no restarts, no warnings in the service logs |
| Migrations | Identity and Group at `0004`, the other six at `0002` |
| Data | Row counts equal the backup from before the update. New: three empty group tables |
| Databases | Each service signs in with its own role. A database of another service is refused |
| mTLS | All eight services accept the gateway's certificate and refuse a client without one |
| RabbitMQ | All eight services sign in over TLS. No alarms. Dead-letter queues are empty |
| Events | The stored audit event was published earlier and still waits in its queue. New deliveries were tested by CI on `1ab7ca5` (`verify-stack.mjs`), not on this stack, to keep test events out of it |
| Existing account | Active, verified contact, platform administrator and organization administrator, as Group receives it from Identity |
| Group | Rules and authorization answer. A group with owner and link was written and rolled back |

Requests with a real access token were checked afterwards, in the demo of CU-050 with two accounts.

## Gate closure

| | |
| --- | --- |
| Pull request | #13, merged on 23 December 2026 with a merge commit after 14 of 14 checks passed, without bypassing the branch protection |
| Release commit | `b7c20e0a6c2cd491a63cb2e54567772ce5780b51`, the same files as the tested `bb71119` |
| Release CI | 5 of 5 workflows, 14 of 14 checks passed |
| Tasks | CU-047 to CU-052 DONE, with the limits in [feat-mvp-gate.md](feat-mvp-gate.md) |

## Development stack after the Gate

Updated on 23 December 2026 to `b7c20e0`, on Alpine, by the Identity chat. Only the eight domain services were replaced. No migration was run.

| Check | Result |
| --- | --- |
| Backup | Taken before the update and restored into a separate temporary server: equal. The earlier backup and rollback images are kept |
| Code | None of 560 Python files in the nine application containers differs from `b7c20e0` |
| Health | 12 of 12 containers healthy, no restarts, no warnings or errors in the service logs. One 503 of `/readyz`, see above |
| Migrations | Identity and Group at `0004`, the other six at `0002` |
| Data | 34 tables: row counts and content equal before and after |
| Databases, mTLS, brokers | Each service has only its own database. All refuse a client without a certificate. RabbitMQ and Redis refuse wrong or missing credentials |
| Events | No dead letters. The stored audit event still waits in its queue |
| Demo group | Two active members, one accepted and two pending invitations. Owner, member and stranger get the right permissions |

Pranesh then signed in to the web app on the updated stack and, as the owner, saw the demo group, both members and the button to invite.

Not checked: a new event through this stack's broker, and a full rollback.
