# CircleUp v2 architecture decision register

Status: APPROVED V1 design baseline by Pranesh on 21 December 2026 through approval of OPEN-01 through OPEN-12 and instruction to update ADRs. These records preserve ADR-001 through ADR-008 from `CircleUp_Architecture_V2_Detailed.pdf`, p. 40, with the V1 constraints below. Implementation, deployment and acceptance are not verified. See the [requirements and remaining decisions](../requirements/baseline-v2.md), [approved business rules](../requirements/business-rules-v1.md) and [MVP scope](../requirements/mvp-v1.md).

| ID | Decision | Rationale / trade-off | Source detail |
| --- | --- | --- | --- |
| ADR-001 | Exactly eight independently deployable domain services: Identity, Group, Expense, Location, Media, Call, Event and Notification | Domain ownership and independent images; higher network and operational overhead | pp. 4–6, 34 |
| ADR-002 | FastAPI REST/JSON and WebSocket gateway; private protobuf gRPC over mTLS | Clients use standard web protocols; internal calls require workload identity plus actor/job authorization. Gateway owns ingress concerns, not domain transactions | pp. 4, 6, 10–14 |
| ADR-003 | One logical PostgreSQL database and restricted role per service, initially on one server; own migrations | Ownership isolation without eight initial servers. No cross-service SQL, shared ORM sessions or distributed database transaction | pp. 18–19, 29 |
| ADR-004 | Live coordinates go Redis Streams -> independent worker -> PostgreSQL commit/outbox -> XACK; synchronous SQL for membership/rules/expenses | Absorb high-frequency ingest; at-least-once processing needs deduplication and sequence guards. Redis receipt is not SQL persistence or zero-loss durability | pp. 20–23 |
| ADR-005 | LiveKit SFU for WebRTC, separate media and control planes | Avoid custom peer mesh; requires room admission/cap enforcement, TURN and measured media capacity. Local LiveKit for development; managed pilot preference is conditional on budget/provider approval (OPEN-14) | pp. 4, 26, 31–32 |
| ADR-006 | Rules/revisions/reports in Group Service; account/organization administration in Identity; each feature enforces its own local limits | One authoritative rules source; Group availability affects guarded operations. No standalone policy service, database, image or endpoint workload | pp. 1, 5–6, 16–17 |
| ADR-007 | Monorepo, short branches, protected main, independent review and GitHub Actions | Reduce contract drift; actual branch protection, required checks and release evidence must be configured and verified; solo developer Pranesh still needs an independent-review arrangement (OPEN-14) | pp. 34–36 |
| ADR-008 | Local Compose first; secured remote staging and ECS/managed AWS production target require explicit spend approval and evidence | Solo developer, budget not finalized; no paid provisioning authorized. Development deadline 27 Dec 2026 and review 28 Dec 2026 IST; local demo does not prove production capacity/HA | pp. 31–33, 38–40; approved OPEN-11/12 |

## Decisions added on 23 December 2026

Approved by Pranesh as D11 of the [coverage report](../contract-coverage.md#differences-from-the-pdf-d11), with conditions. ADR-001 to ADR-008 stay in force. In particular ADR-004 is unchanged: live coordinates go Redis Streams -> worker -> PostgreSQL -> XACK. ADR-011 concerns only the last step, from Location to the gateway.

These are decisions, not finished work. What must be built is in the [implementation requirements](../requirements/implementation-requirements.md).

| ID | Decision | Instead of (PDF) | Conditions and consequences | Tests |
| --- | --- | --- | --- | --- |
| ADR-009 | Services trust the acting account in call metadata because of mTLS and a caller list per method | A signed token naming the user (pp. 12-13) | **Local development only.** A compromised gateway or allowed caller could act as any user. **Replaced in Wave 1 by CU-029:** Identity signs a 60-second principal with its workload key and every service verifies it ([gateway guide](../gateway.md#authentication)). Closing the gate remains a public-launch gate (OPEN-21) | T-10, T-11 |
| ADR-010 | Group and Identity revoke access by calling Location and Call directly. Every active session also holds a short lease that must be renewed | `group.member_removed` event (p. 15) | The request is stored with the change, repeated until it succeeds and resumed after a restart. Lost requests are caught by the lease. A session that cannot be confirmed ends. The [time budget](../requirements/business-rules-v1.md#five-second-revocation-budget) totals 5 seconds. An outage of Group or Identity ends active calls and sharing | T-03, T-07, T-09 |
| ADR-011 | Location and Notification stream live updates to the gateway over gRPC | Redis Pub/Sub to the gateway (p. 4) | The gateway stays off `data_net`. Not accepted for launch until the 5,000-user load test passes | T-04, T-11 |
| ADR-012 | `Idempotency-Key` is required for `CreateExpense` and `ProposeSettlement`, optional on other writes | Required on all repeatable writes (p. 12) | The gateway and the service both refuse a missing key. Results are stored in the business transaction, per account, operation and group. A different request with the same key is refused | T-06 |
| ADR-013 | A shared event library with one consumer per service. Timed jobs run in the owning service from its own database | Celery workers and Beat (pp. 4, 7, 23) | Due jobs are rows, claimed with a lock, retried with increasing delays and picked up again after a restart. No job exists only in memory | T-08, T-10 |
| ADR-014 | Call and Event ask Notification directly to ring and remind | RabbitMQ `call.ring` (p. 23) | The caller stores the pending request with its own change, repeats it with the same deduplication ID until it is accepted or expires, and resumes after a restart. An expired ring is never delivered | T-07, T-08 |
| ADR-015 | The app refreshes the album. There is no live album update | Broadcast album update (p. 25) | The 5-second photo target measures when another member can download the photo, not when it appears by itself | T-05 |

## Decisions added on 25 December 2026

Approved by Pranesh on 25 December 2026. ADR-001 to ADR-015 stay in force, except that ADR-016 will complete what CU-029 began in place of ADR-009. Context, options and automated
tests are in [ADR-016](ADR-016-verified-user-between-services.md) and [ADR-017 to ADR-025](ADR-017-to-025-decisions-since-wave-1.md).

**ADR-016 is approved but NOT BUILT, so the gate OPEN-21 stays open.**

| ID | Decision | Conditions and consequences | Tests |
| --- | --- | --- | --- |
| ADR-016 | Option C: work for a user needs the principal signed by Identity, and background work gets its own, narrower methods | **To be built only after the review on 28 December 2026.** No public launch until it is built and somebody independent has checked it. It changes the frozen contracts and the shared library. The risk that stays must be accepted in writing | T-09, T-10, T-11 |
| ADR-017 | Only Identity holds the key for matching addresses. Group stores and compares references | A stolen Group database reveals no address. If the key is lost, open invitations must be sent again | T-02 |
| ADR-018 | Media removes a photo's metadata before publishing it, and refuses animated pictures | Members do not get the exact original file. Orientation and colours stay | T-05 |
| ADR-019 | Only direct debts can be settled. The simplified list is a suggestion | A suggested payment between people without a direct debt cannot be recorded. An expense with a former member can be voided, not changed | T-06 |
| ADR-020 | LiveKit is built from its source with patched libraries. Call alone opens rooms, admits and removes | Rebuild it for every security fix, and go back to an official image that passes the scan. If every Call process is down, nobody removes people from a running call | T-07 |
| ADR-021 | The browser's call token stays in memory, lives 30 seconds and goes only to the configured LiveKit address | Microphone, camera and this address only on the call page. `ws` only on a developer's own computer, never deployed | T-07 |
| ADR-022 | Map tiles come through CircleUp's own server, from OpenFreeMap for the pilot | The provider does not learn who looks. It gives no contract and no guarantee, so look at it again before a public launch (OPEN-14) | T-04 |
| ADR-023 | Besides the list in the app only push is on by default. Reminders go to those who said yes or maybe, and to the creator unless they said no. A planned call does not start if its creator has left | Invitations and codes always go to their address. Without a push provider, a reminder is seen only in the app (CU-094) | T-08 |
| ADR-024 | Images stay on Alpine until the load test (CU-162) | Permission checks are slower there. The 5,000-user target is not met today. After the measurement: a fast protobuf for Alpine, or another base image | T-11 |
| ADR-025 | Web sessions stay in one server's memory for the demo and the pilot | One server for each app, and a restart signs everybody out. **A shared store is needed before a second server or a public launch.** It is not built | T-11 |

## V1 approval consequences

OPEN-01 through OPEN-12 are approved. ADR identifiers and eight-service boundaries are unchanged. ADR-005's managed-provider preference is conditional, ADR-007 retains independent review despite solo staffing, and ADR-008 is refined to local-first development with a paid-provisioning gate. Pranesh is the solo developer; the source's parallel staffing assumption is superseded. No automatic release is scheduled for the 28 December review.

Business defaults and behavior are authoritative in [business-rules-v1.md](../requirements/business-rules-v1.md): 18+ invitation-only pilot, strict scoped composition, 2–20 members, 10,000,000-byte files, 1 GB storage, eight-seat/60-minute calls, <=5-second active revocation, <=60-second signed download access, bounded location retention and two-party settlement confirmation. Do not embed conflicting defaults in contracts or service implementations.

First-release RPO 15 min/RTO 2 h and seven-day encrypted backup retention are approved objectives, requiring an isolated drill. Location cleanup and deletion/expiry replay across restore must be resolved under OPEN-16 before claiming compliance with these product rules. Remaining public-launch, provider, test-profile and recovery decisions are OPEN-13 through OPEN-16, plus the OPEN-21 security gate, not a reopening of the twelve approvals.

## Boundary and port contract

Gateway, workers, frontend apps and LiveKit are deployment units, not extra domain services. Internal service ports remain private; `50053` is reserved and unassigned (pp. 5, 8).

| Repository service | gRPC port | Owned database |
| --- | --- | --- |
| `services/identity-svc` | 50051 | `identity_db` |
| `services/group-svc` | 50052 | `group_db` |
| `services/expense-svc` | 50054 | `expense_db` |
| `services/location-svc` | 50055 | `location_db` |
| `services/media-svc` | 50056 | `media_db` |
| `services/call-svc` | 50057 | `call_db` |
| `services/event-svc` | 50058 | `event_db` |
| `services/notification-svc` | 50059 | `notification_db` |

Clients enter through HTTPS/WSS edge -> gateway -> owning domain. Direct TLS S3 uploads/downloads and LiveKit connections are separate data paths admitted by the owning service. Do not proxy media bytes through the business gateway or expose databases publicly (pp. 4, 8, 25–26).

## Supporting design commitments

- Cognito OIDC authorization-code/PKCE; web/admin BFF holds tokens server-side; mobile uses secure platform storage. Identity checks current account state; Group authorizes resource actions (p. 14).
- Domain outboxes publish durable events through RabbitMQ; consumers are idempotent. Timed jobs and notification requests follow ADR-013 and ADR-014. Redis Pub/Sub supports live fanout, not durable admission. WebSocket reconnect fetches authoritative state (pp. 23, 27–29).
- Integer minor-unit financial accounting; exact sum and zero-sum ledger invariants; stable rounding, idempotent settlements and one currency per group ledger (p. 24).
- Private S3 objects with short-lived signed access, transactional quota reservations and actual file validation; consent-based location with stop/expiry; scoped call tokens and server-enforced room limits (pp. 20, 25–26).
- Next.js/TypeScript member and admin apps; React Native/Expo development-build mobile; Python/FastAPI/gRPC backend; PostgreSQL, Redis, RabbitMQ; Docker/AWS/Terraform and Actions. PDF version numbers are proposed baselines; exact compatible versions/digests must be pinned after smoke testing (p. 7).

## Validation and change control

T-10 proves topology, private ports, mTLS negative cases, gateway routing, Redis-to-SQL sequencing and review/CI controls. T-03 covers replay/stop/recovery; T-06 covers exact finance; T-09 covers rule revisions and scope; T-11 covers measured capacity, security and restore. All remain NOT RUN.

Record future changes with context, selected alternative, consequences, approval/status, source/requirement links and tests affected. Preserve existing IDs and mark superseded decisions explicitly. Do not treat document snippets as runnable Docker, Terraform or CI files.
