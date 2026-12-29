# Status: feat/foundation (Wave 0)

Tasks CU-013 to CU-019 and CU-147. The repository defines no per-task acceptance
criteria for these IDs, so the criteria below were written before each task was
started. They derive from the [ADR register](../adr/README.md), the
[business rules](../requirements/business-rules-v1.md) and the
[network and port registry](../compose-network-and-ports.md).

Status values: OPEN, DONE, BLOCKED. DONE means every criterion was met and its
checks ran and passed.

| Task | Status | Evidence |
| --- | --- | --- |
| CU-013 | DONE | Four gaps fixed: service folders were locked by a test, only the gateway could call services, no per-service dependencies, tests wired for one package. `verify-service-images.mjs` passes |
| CU-014 | DONE | One gap fixed: function grants did not converge on re-run. `verify-databases.mjs` passes on a fresh server and fails without the fix |
| CU-015 | DONE | `packages/circleup-db` tests; migration step of `verify-stack.mjs`. Fixed 22 December 2026: the check that models match the database ignored every table |
| CU-016 | DONE | Reopened 22 December 2026 after a coverage review. All criteria are met. Criterion 12: Pranesh approved freezing the contracts of the final [coverage report](../contract-coverage.md) on 23 December 2026, and left the remaining details to Claude |
| CU-017 | DONE | Reviewed with CU-016. All criteria are met and tested. Frozen with CU-016 |
| CU-018 | DONE | `gateway/tests/test_gateway.py`; gateway step of `verify-stack.mjs` |
| CU-019 | DONE | `packages/circleup-grpc/tests/test_client.py` |
| CU-147 | DONE | First GitHub run: [all jobs passed](https://github.com/Pranesh-I/CircleUp/actions/runs/51113465267) |

## Known limits

- All service methods return `UNIMPLEMENTED`. Until the Identity track builds
  `ResolvePrincipal`, every authenticated gateway request returns 501.
- The edge proxy (`caddy-edge`) is not part of these tasks, so a browser on the host
  cannot reach the gateway yet.
- WebSocket routes and the LiveKit webhook have a contract and a module per track in
  the gateway, but no implementation.
- The contracts are frozen since 23 December 2026. No independent review took place (OPEN-14).
- Trusting the account in call metadata is accepted for local development only (OPEN-21). CU-029 replaces it in Wave 1.
- Idempotency keys are required and checked, but nothing stores results yet (CU-051). A repeated request is
  therefore not yet deduplicated.
- The [event library](../domain-events.md) is tested against a real broker, but no service uses it yet. There is
  no alert or resend tool for dead-letter queues, and nothing prunes sent events.
- The approved rules on ownership transfer, former members, storage and the five-second limit are
  specified, not built. They are listed per task in the
  [implementation requirements](../requirements/implementation-requirements.md).
- Trace export is tested up to the exporter. No collector is deployed.
- PostgreSQL inside Compose still uses the local-only exception without TLS.

## Acceptance criteria

### CU-013: Dockerfiles and entrypoints (audit of merged work)

1. All eight services build from hash-locked wheels into non-root, read-only
   images and become healthy through their own mTLS probe.
2. An image refuses to run as another service and exits 0 on SIGTERM.
3. A track can add source files, tests and a Python dependency to its service
   without editing a shared file or another service's folder.
4. Each service accepts only the callers its responsibilities need, and the
   allowlist in Compose matches one reviewed registry.

### CU-014: databases and roles (audit of merged work)

1. Eight databases, each with a DDL-only migrator and a DML-only app role, and
   no access to any other database.
2. Provisioning is idempotent and additive, and a re-run converges the grants on
   **existing** tables, sequences and functions, not only on future ones.
3. The live verifier passes against a fresh server.

### CU-015: Alembic migrations and test isolation

1. Each service owns its migration history inside its own folder, with exactly
   one head, and stores its version table in its own schema.
2. Migrations run as the migrator role from the service's own image. Service
   containers never receive the migrator password.
3. Upgrade is repeatable, concurrent runs are serialized, and a downgrade to
   base followed by an upgrade succeeds.
4. The app role can read but not change the version table, before and after
   provisioning is re-run.
5. Tests get a disposable database with the production privilege model. Each
   test is rolled back, parallel sessions cannot see each other, and the harness
   cannot drop a database it did not create.

### CU-016: protobuf contracts

1. Versioned contracts exist for all eight services, covering FR-01 to FR-08,
   plus shared action and error enums.
2. Contracts follow the approved rules: integer minor units, no DOB or age
   exposed to other services, no media bytes over gRPC, no client-chosen actor.
3. Generated Python stubs are committed, reproducible from pinned tools, and
   checked for drift. `buf lint` passes.
4. Every service registers its contract. Unbuilt methods return `UNIMPLEMENTED`,
   never `INTERNAL`.

Added when the task was reopened:

5. Every approved requirement and rule is traced to an RPC, event or stated
   non-contract mechanism, or is listed as partial or missing with its open decision.
6. An existing account can accept or decline an organization invitation.
7. Account deletion reaches the seven other services through a durable, idempotent
   event, and each one reports back so that Identity can prove completion.
8. Suspension, reinstatement and moderation of a reported photo reach Group's audit
   log through a durable, idempotent event.
9. An event creator chooses audio or video, with audio as the default. No microphone
   or camera starts automatically.
10. An organization administrator can reach a reported photo only through its report.
11. Every internal method names its callers, and the server refuses all others.
12. Pranesh has approved the coverage report. Until then the task stays open.

Added with the approval of D2 to D10 and D12:

13. Reports have a category and a reviewing status. Reported photos are open to organization
    administrators in their organization and to platform administrators for independent
    groups, only until the report closes.
14. Organization invitations can be listed and withdrawn, and a member can leave.
15. Each service has its own broker credentials. The broker refuses other services' event
    types and queues, a forged sender and any new queue.
16. An event commits with its change and survives a broker outage and a broker restart. A
    repeated event is applied once, and one that keeps failing is kept, not lost.
17. The approved rules, including the fallback when no member can become owner, are in the
    business rules.

Added with the approval of D1 and D11:

18. An owner's deletion of another member's photo and ending of another member's call can be audited, and
    only Identity, Media and Call may publish audit events.
19. Profiles are returned only for a shared group or to a named service for a named purpose.
20. Active sessions can be rechecked in batches, and the documented steps of the revocation budget add up to at
    most 5 seconds.
21. The last organization administrator is protected by a stable error, and recovery carries a reason.
22. The decisions are recorded as ADR-009 to ADR-015, and what remains to be built is listed per task.

What the tracks must build and test is in the
[implementation requirements](../requirements/implementation-requirements.md).

### CU-017: gateway OpenAPI, request IDs and compatibility

1. Every public method of all eight services has one REST route, declared next to
   the RPC. Internal methods have no route.
2. The OpenAPI document is generated, committed and checked for drift.
3. Every response carries `X-Request-ID`. A well-formed client ID is kept, any
   other is replaced, and the ID reaches the domain service.
4. Breaking protobuf and OpenAPI changes against the base branch are detected.
5. (Added on review) The new public methods have routes, no internal method or event
   appears in the document, and no reported-photo route accepts a photo ID.
6. (Added with D11) `CreateExpense` and `ProposeSettlement` are refused without an `Idempotency-Key` by the gateway and
   by the service, and the OpenAPI document marks it as required.

### CU-018: FastAPI gateway

1. The gateway serves every OpenAPI route over TLS and forwards it to the owning
   service, with one error format that leaks no internal detail.
2. Authentication fails closed. Clients cannot set the actor identity.
3. Liveness does not depend on other services; readiness reports each service and
   fails when a required one is down.
4. The gateway runs in Compose on `edge_net` and `svc_net` only, without
   database credentials or host ports.
5. Each track has its own gateway module for non-generated routes.

### CU-019: gRPC clients

1. Channels are mTLS only and verify the server's name.
2. Every unary call has a deadline, and a nested call never outlives its caller.
3. Only methods declared side-effect free are retried, only on `UNAVAILABLE`,
   with a fixed attempt limit and backoff inside the deadline.
4. Request ID, actor and W3C trace context propagate across services, and trace
   IDs appear in logs. Trace export is off unless configured.

### CU-147: PR checks

1. Every PR into `release/*` or `main` runs lint, type checks, unit tests,
   protobuf and OpenAPI compatibility, Compose build and scans.
2. Actions and tool images are pinned to immutable digests, with read-only
   permissions.
3. The same checks can be run locally.
4. Secret, dependency and image scans fail the PR on findings at the stated
   threshold.
5. The new workflow has succeeded on GitHub.
