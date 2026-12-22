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
| CU-015 | DONE | `packages/circleup-db` tests; migration step of `verify-stack.mjs` |
| CU-016 | DONE | `packages/circleup-proto` tests; `check.mjs contracts` |
| CU-017 | DONE | `gateway/tests/test_openapi.py`; `check-compat.mjs --self-test` |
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
- Open decisions OPEN-17 to OPEN-20 may still need contract additions.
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

### CU-017: gateway OpenAPI, request IDs and compatibility

1. Every public method of all eight services has one REST route, declared next to
   the RPC. Internal methods have no route.
2. The OpenAPI document is generated, committed and checked for drift.
3. Every response carries `X-Request-ID`. A well-formed client ID is kept, any
   other is replaced, and the ID reaches the domain service.
4. Breaking protobuf and OpenAPI changes against the base branch are detected.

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
