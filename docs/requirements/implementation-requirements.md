# Implementation requirements by task

Written for the chats that build each track. Last updated 23 December 2026.

**Nothing on this page is built.** The contracts can express these rules, and the shared
code named below exists, but every service method still returns `UNIMPLEMENTED`. A task
is Done only when its points here are implemented and tested. The task list and waves come
from [CircleUp_Parallel_Plan.md](../../CircleUp_Parallel_Plan.md). The rules themselves
are in the [business rules](business-rules-v1.md).

Decided on 23 December 2026: invitations live 7 days, contact verification codes 10 minutes. Where a value is
still open, such as the ring time, the task starts with a
sensible default in configuration and names it in its status file. Legal retention periods are not
among these: they stay with OPEN-13.

Already available: required idempotency keys are enforced by the gateway and the service
library, caller lists per method, and the [event library](../domain-events.md).

## Wave 1: Identity (CU-020 to CU-031, except CU-025 and CU-026)

| Task | Must be implemented and tested |
| --- | --- |
| CU-022 | An organization keeps an administrator. The last one cannot leave, step down or remove themselves (`LAST_ORGANIZATION_ADMIN`), also when two administrators try at the same moment |
| CU-022 | A platform administrator can appoint an active member as administrator, with a reason and an audit event in the same transaction |
| CU-022 | Removal or leaving ends every organization right from the next request. The account and its group memberships stay |
| CU-024 | `ResolvePrincipal` and `CheckEligibility` read committed state, never a cache |
| CU-028 | `CheckEligibilityBatch` answers 500 accounts well within the 1-second timeout and includes `sessions_valid_after` |
| CU-028 | `BatchGetProfiles` asks Group `AuthorizeProfiles` and leaves out every other ID without saying why. If Group is down it fails. `GetProfilesForService` answers only Expense and Group |
| CU-029 | The task says "sign internal principal context". **Decided 23 December 2026: build it in Wave 1, first**, because every service depends on it. It must let a service verify the acting user without trusting the calling workload (OPEN-21). It changes the frozen shared library, so agree the design with Pranesh before editing `packages/circleup-grpc` |
| CU-031 | Negative tests: a stranger's ID in `BatchGetProfiles`, a removed organization administrator, an organization administrator who tries to suspend an account |

## Wave 1: Group (CU-025, CU-026, CU-032 to CU-040)

| Task | Must be implemented and tested |
| --- | --- |
| CU-032 | Former memberships stay recorded, because profile access and debts need them |
| CU-037 | The invitation preview shows the inviter's name through `GetProfilesForService`, and nothing about other members |
| CU-039 | Only the owner removes members. Administrators are refused |
| CU-039 | `AuthorizeProfiles`: only current and former members of a group the asking account currently belongs to |
| CU-040 | `Authorize` implements the whole [role and state table](../contract-coverage.md#group-role-table-d1), with one test per cell |
| CU-040 | `AuthorizeSessions` answers 500 sessions well within the 1-second timeout, from committed data. If Identity is down it fails |

## Wave 1: Web (CU-041 to CU-046)

| Task | Must be implemented and tested |
| --- | --- |
| CU-041 | The API client creates one `Idempotency-Key` per user action and repeats it on a retry |
| CU-046 | Names that the API leaves out are shown as unknown, not as an error |

## Wave 1 gate (CU-047 to CU-052)

| Task | Must be implemented and tested |
| --- | --- |
| CU-051 | Shared idempotency storage: a unique row per account, operation, group and key with a hash of the request and the result, written in the business transaction. Same request: same result. Different request: 409 `IDEMPOTENCY_KEY_REUSED`. Two at once: one executes. A failed attempt stores nothing. The outbox and inbox half of this task already exists |
| CU-052 | The relay and its retries exist. "Configure Celery retries" is replaced by ADR-013: shared code for timed jobs as database rows, claimed with a lock, retried, and resumed after a restart |
| CU-052 | An alert for dead-letter queues, a tool to send their messages again, and deletion of old sent events |

## Later waves

| Task | Must be implemented and tested |
| --- | --- |
| CU-056 | Removing or leaving stores the revocation requests in the same transaction, repeats them until they succeed and resumes after a restart |
| CU-057 | After account deletion the longest-standing eligible member becomes owner. If there is none, the group closes. If Identity is down, the decision waits |
| CU-057 | Closing a group keeps its debts. A group with other members cannot be closed |
| CU-062 | Suspension stores its revocation requests like CU-056. Only platform administrators suspend |
| CU-064 | Audit entries of a group owner's action are visible to the administrators of that group's organization |
| CU-069, CU-070 | Unchanged by ADR-011: Redis Streams, then the worker, then PostgreSQL, then XACK |
| CU-072 | Leases for sharing and for viewers, as in the [five-second budget](business-rules-v1.md#five-second-revocation-budget). Measured at the server from the commit, also with RabbitMQ stopped, with `RevokeSharing` blocked, with Group stopped, with a slow network and with a client that ignores everything |
| CU-078 | No link to a reported photo after the report closes. A link expires at most 60 seconds after the access check, not after signing |
| CU-080 | An owner who deletes another member's photo is audited in the same transaction. A member who deletes their own is not |
| CU-085, CU-089 | `CreateExpense` and `ProposeSettlement` use the storage from CU-051 |
| CU-085 | Only the creator changes or voids an expense. The owner is refused |
| CU-089 | A former member settles their own debts, also after the group has closed, and is refused everything else |
| CU-092 | A notification is stored before the call is answered. Repeats with the same deduplication ID are ignored, and nothing is delivered after it expires |
| CU-096 | The owner may change, cancel and trigger any event. A changed time, place or start action, or a cancellation, notifies the creator and everyone who answered yes or maybe, except the person who did it |
| CU-098, CU-099 | Reminders use the timed jobs from CU-052, not Celery. A restart neither loses nor repeats one |
| CU-103 | Ringing is stored with the call, repeated until accepted, and dropped when ringing ends |
| CU-105 | Leases for call seats, measured like CU-072. A removed participant cannot rejoin with an old token. An owner who ends another member's call is audited |
| CU-105 | If LiveKit does not answer, a removal cannot be confirmed. Repeat it, close the room and raise an alert |
| CU-071 | Added 23 December 2026, for the gateway's WebSocket routes: leases for the account of every open connection, renewed with `CheckEligibilityBatch`. |
| CU-153 | Alerts for dead-letter queues, for revocation requests that keep failing and for lease checks slower than 1 second |
| CU-162 | The 5,000-user load test includes open gRPC streams and lease renewals for 4,000 call seats, 1,000 sharers and all connections. ADR-011 stays conditional until it passes |
| CU-164 | OPEN-21: verifiable actor identity and authorization, before any public launch. How: [ADR-016](../adr/ADR-016-verified-user-between-services.md), option C, approved on 25 December 2026. **Not built**; to be built after the review |
| CU-166 | Stop and restart Group, Identity, Notification, RabbitMQ and each worker. No revocation, reminder, ring or event is lost, and nothing happens twice |
