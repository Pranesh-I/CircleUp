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

## V1 approval consequences

OPEN-01 through OPEN-12 are approved. ADR identifiers and eight-service boundaries are unchanged. ADR-005's managed-provider preference is conditional, ADR-007 retains independent review despite solo staffing, and ADR-008 is refined to local-first development with a paid-provisioning gate. Pranesh is the solo developer; the source's parallel staffing assumption is superseded. No automatic release is scheduled for the 28 December review.

Business defaults and behavior are authoritative in [business-rules-v1.md](../requirements/business-rules-v1.md): 18+ invitation-only pilot, strict scoped composition, 2–20 members, 10,000,000-byte files, 1 GB storage, eight-seat/60-minute calls, <=5-second active revocation, <=60-second signed download access, bounded location retention and two-party settlement confirmation. Do not embed conflicting defaults in contracts or service implementations.

First-release RPO 15 min/RTO 2 h and seven-day encrypted backup retention are approved objectives, requiring an isolated drill. Location cleanup and deletion/expiry replay across restore must be resolved under OPEN-16 before claiming compliance with these product rules. Remaining public-launch, provider, test-profile and lifecycle decisions are OPEN-13 through OPEN-20, not a reopening of the twelve approvals.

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
- Domain outboxes publish durable jobs through RabbitMQ; consumers are idempotent. Redis Pub/Sub supports live fanout, not durable admission. WebSocket reconnect fetches authoritative state (pp. 23, 27–29).
- Integer minor-unit financial accounting; exact sum and zero-sum ledger invariants; stable rounding, idempotent settlements and one currency per group ledger (p. 24).
- Private S3 objects with short-lived signed access, transactional quota reservations and actual file validation; consent-based location with stop/expiry; scoped call tokens and server-enforced room limits (pp. 20, 25–26).
- Next.js/TypeScript member and admin apps; React Native/Expo development-build mobile; Python/FastAPI/gRPC backend; PostgreSQL, Redis, RabbitMQ; Docker/AWS/Terraform and Actions. PDF version numbers are proposed baselines; exact compatible versions/digests must be pinned after smoke testing (p. 7).

## Validation and change control

T-10 proves topology, private ports, mTLS negative cases, gateway routing, Redis-to-SQL sequencing and review/CI controls. T-03 covers replay/stop/recovery; T-06 covers exact finance; T-09 covers rule revisions and scope; T-11 covers measured capacity, security and restore. All remain NOT RUN.

Record future changes with context, selected alternative, consequences, approval/status, source/requirement links and tests affected. Preserve existing IDs and mark superseded decisions explicitly. Do not treat document snippets as runnable Docker, Terraform or CI files.
