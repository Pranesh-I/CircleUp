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
| `identity_svc/cognito.py` | Waits at most 3 seconds for Cognito. One of 13 tries on the development computer timed out during a short network delay. Until Identity has loaded the keys after a restart, a sign-in at such a moment answers 503; trying again works |

## After the remaining features, if time permits

- CU-040 has a small margin on an overloaded computer: 0.89 s at worst, against a limit of 1 s. The branch
  `experiment/debian-images` would allow a faster protobuf. It is paused, not built and not measured.

## Development stack after the merge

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

Not checked here: requests with a real access token, because they need a person to sign in.
