# CU-014 validation record

Task: *Provision eight PostgreSQL databases and least-privilege service roles*
(Platform, owner Pranesh). See the [service database guide](service-databases.md).

## Delivered

- **Registry:** `infra/postgres/service-databases.json` defines the eight
  databases, schemas, migration roles and runtime roles (ADR-003).
- **Credentials:** `bootstrap-secrets.mjs` now also creates 16 role passwords,
  in the same format and with the same preserve-existing behaviour as CU-008.
- **Provisioner:** `scripts/infra/provision-databases.mjs` is idempotent and
  additive. It sends only host-computed SCRAM-SHA-256 verifiers to the server.
- **Verifiers:** `scripts/infra/verify-databases.mjs` checks the catalog, then
  runs the in-network behaviour checks in `check-databases.sh`.
- **Compose:** each domain service joins `data_net` and mounts only its own
  app-role password, with the `CIRCLEUP_DB_*` settings. Migrator credentials
  are never mounted. The CU-013 verifier and static tests were updated to match.
- **Health check:** the CU-013 Dockerfiles now use a 10s health-check timeout
  with a 30s start period. See the host finding below.
- **CI:** a new job, `database-provisioning`, in `ci-database.yml`.
- **Static tests:** `test_database_registry.py`.

## Verification (local, 22 December 2026; PostgreSQL 16.14 on the existing CU-008 volume)

| Check | Result |
| --- | --- |
| `node scripts/infra/bootstrap-secrets.mjs` | 16 role passwords created; existing passwords and PKI preserved |
| `node scripts/infra/verify-databases.mjs` | PASS: provisioning ran twice; pre-existing databases kept; catalog checks for 16 roles and 8 databases; behaviour checks for all 8 services; no probe objects left behind |
| `node scripts/infra/verify-infrastructure.mjs --recreate` (CU-008 regression) | PASS, 14/14; the admin path is unaffected by the `PUBLIC` revocations |
| `node scripts/platform/test-grpc-platform.mjs -q` | 79 passed |
| `node scripts/platform/verify-service-images.mjs` | PASS, with the new `data_net` and DB-secret wiring |
| Default Compose services | Unchanged: postgres, rabbitmq, redis |

### Findings resolved during verification

1. **The check script lost track of its database.** POSIX `sh` has no local
   variables, so the check helpers overwrote the loop's `$db`. The first run
   therefore aimed its cleanup at the wrong database and left one probe
   table/function in `identity_db`. Helpers now use only `_`-prefixed names,
   and probe names are random (`$$` is always 1 in a container). The leftover
   objects were dropped. A catalog scan of all eight databases found no
   remaining `cu014_*` objects.
2. **Health checks were too tight for a loaded host.** While other unrelated
   local projects kept two containers at about 100% CPU, `docker exec` took
   1.8s and `import grpc` took 2s. The 5s health-check timeout then marked
   healthy servers unhealthy; the RPC itself took 30ms. The timeout is now
   10s, with a 30s start period. The probe's 3s RPC deadline is unchanged,
   so a hung server still fails. The verifier's wait limit went from 90s to
   150s.

## Not claimed

- Remote CI success, until the workflow has run on GitHub.
- Migrations or tables (CU-015).
- Application database code.
- PostgreSQL TLS (the CU-008 local-only exception still applies).
- Backup or restore of the new databases (OPEN-16 / T-11).
- Production roles or secret delivery.
