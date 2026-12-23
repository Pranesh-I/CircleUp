# Wave 1 follow-up tasks

What was left open when #11 (Identity), #9 (Group) and #10 (Web) were merged on 23 December 2026.
Rows without a task ID are not in the tracker yet. Nothing here has been started.

## Decisions needed

| Subject | Question |
| --- | --- |
| Group invitations by email or phone | How does Group check that an address belongs to the caller? The frozen contract has no way |
| Lifetimes | Are 7 days for invitations and 10 minutes for contact codes right? They are defaults that nobody decided |
| OPEN-21 | Internal methods that name an account trust the calling service. Must be settled before launch |
| Independent review | Nobody except Claude Code has reviewed #9, #10 and #11 |

## Features that are missing

| Task | What |
| --- | --- |
| CU-091 onwards | Notification. Until then, API invitations and contact codes answer 503; the operator command creates invitations |
| CU-051 | Idempotency storage. Until then, a retry after a lost answer can create a second group |
| CU-056 | End calls and sharing when a member is removed or leaves |
| CU-062 | End calls and sharing when an account is suspended |
| No task | `ListGroupInvitations`, `RevokeInvitation` and `ListMyInvitations` in Group. They answer 501, so a link cannot be withdrawn |
| No task | `DeleteMyAccount`. It needs the erasure reports of all services |
| No task | Consumer for `group-svc.audit.recorded`. The first audit event waits in the queue |
| No task | A container and Compose entry for the web app, and a session store that survives a restart |

## Defects and tests

| Where | What |
| --- | --- |
| `circleup_grpc/interceptors.py` (shared) | A call that the caller cancels is logged with `grpc_code` `OK`. Only the log is wrong |
| `scripts/db/new-revision.mjs` (shared) | Fails for every service, because it does not find `circleup_events` |
| `test_one_person_with_many_links_joins_once` | Failed once on an overloaded computer, never since. Cause unknown |
| Web browser tests | Requests froze for 10 seconds once, and the test sign-in page did not load once. Both passed when repeated. Cause unknown |
| Web sign-in | Refreshing an expired token has not been tested with the real Cognito |
| End-to-end script of the Web track | Not in the repository yet |

## After the remaining features, if time permits

- CU-040 has a small margin on an overloaded computer: 0.89 s at worst, against a limit of 1 s. The branch
  `experiment/debian-images` would allow a faster protobuf. It is paused, not built and not measured.
