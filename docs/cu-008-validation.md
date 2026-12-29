# CU-008 completion and validation record

Date: 21 December 2026 (IST). Branch: `chore/infrastructure-bootstrap`.
Base commit: `211fbf6`; evidence applies to the uncommitted working tree reviewed
in this task. Docker Engine 29.6.2, Docker Compose 5.3.1, Linux containers on
Windows Docker Desktop. No commit, push, merge, PR or remote CI run was performed.

## Outcome and scope

CU-008's local implementation and required infrastructure acceptance checks are
complete. PostgreSQL, Redis and RabbitMQ are running and healthy. PostgreSQL's
existing configuration, credentials, container and named volume were preserved.
Only CircleUp's new Redis/RabbitMQ services were recreated for persistence tests.
No unrelated Docker resource was stopped, reconfigured or deleted. No volume was
deleted. Git publication and manual review remain pending.

RabbitMQ's permitted local server-TLS prerequisite was implemented without a CA,
client certificates or service mTLS. CU-011 remains a separate future task; it is
not claimed complete. No application logic or provider/cloud setup was added.

## Files

Modified:

- `infra/compose/compose.yaml`: Redis/RabbitMQ services, pins, secrets, volumes,
  tmpfs runtime configuration and health checks; PostgreSQL block unchanged.
- `docs/compose-network-and-ports.md`: distinguish implemented infrastructure
  from planned application/media workloads; link the bootstrap guide.
- `README.md`: link the infrastructure setup guide.

Created:

- `.gitattributes`: preserve LF for Linux-facing scripts/configuration.
- `infra/compose/runtime/read-password.sh`: strict 64-byte secret validation.
- `infra/compose/runtime/redis-entrypoint.sh`, `redis-healthcheck.sh`, `redis.conf`:
  disabled default user, hashed bootstrap ACL, authenticated health and AOF.
- `infra/compose/runtime/rabbitmq-entrypoint.sh`, `rabbitmq.conf`,
  `rabbitmq-enabled-plugins`: private runtime configuration, AMQPS-only broker,
  loopback distribution and disabled optional plugins.
- `scripts/infra/bootstrap-secrets.mjs`: repeatable exclusive secret creation and
  limited self-signed server-certificate generation/validation.
- `scripts/infra/check-infrastructure.py`, `verify-infrastructure.mjs`:
  disposable clients, negative cases, persistence tests and scoped cleanup.
- `docs/infrastructure-bootstrap.md`: reproducible setup and operational guide.
- This validation record.

Local Redis/RabbitMQ password files and RabbitMQ certificate/key material were
created only in the existing ignored `infra/compose/secrets/` directory. The
existing PostgreSQL secret was not rewritten. No secret file is tracked/staged.
`.env.example`, `.gitignore`, CI workflow and repository smoke script are unchanged.

## Verified versions and digests

| Runtime | Executed version | Pinned SHA-256 digest |
| --- | --- | --- |
| PostgreSQL Alpine | 16.14 | `57c72fd2a128e416c7fcc499958864df5301e940bca0a56f58fddf30ffc07777` |
| Redis Alpine | 7.4.12 | `7f7d30b7fdd09467bac58198a1f166dd69789d348d4fe859cccb20e0cf287fbe` |
| RabbitMQ Alpine | 4.4.2 | `7238c0fb55d0f18f338b675113e8d09222a2bf9749cd3bccc74e88a8fae99151` |

Images were pulled and their actual repository digests inspected. Redis and
RabbitMQ version binaries were executed before pinning; PostgreSQL's existing
binary also reported 16.14. The transient client used the pinned Python base
documented in the bootstrap guide and Pika 1.3.2, not an application dependency.

## Acceptance results

| Required criterion | Status | Observed evidence |
| --- | --- | --- |
| Preserve existing PostgreSQL implementation | PASS | Compose block comparison passed after newline normalization; original container `ca9ebf6179a3` and `circleup_postgres_data` retained |
| PostgreSQL health/authenticated SQL | PASS | Healthy; local and authorized cross-container `SELECT 1` returned `1`; wrong password rejected |
| Verified/pinned Redis 7 Alpine | PASS | Runtime 7.4.12; repository digest matches Compose pin |
| Redis startup and authenticated health | PASS | Healthy; authenticated PING returned PONG |
| Redis unauthenticated/incorrect credentials | PASS | NOAUTH and WRONGPASS rejection respectively |
| Redis SET/GET/DEL and cross-container access | PASS | Authorized disposable client completed all operations |
| Redis Streams compatibility | PASS | XADD and XRANGE worked; temporary stream deleted |
| Redis AOF/named volume persistence | PASS | WAITAOF confirmed local fsync; key survived a new container ID and was removed |
| Verified/supported RabbitMQ image pin | PASS | Runtime 4.4.2; official 4.4 community-support line checked; digest pinned |
| RabbitMQ startup/readiness | PASS | Healthy; check_running and check_port_connectivity succeeded |
| RabbitMQ required listeners | PASS | AMQPS 5671; distribution 25672 bound to 127.0.0.1; no plaintext or optional HTTP listener reachable from peers |
| Authenticated AMQPS | PASS | Client verified trusted certificate and DNS hostname rabbitmq before connecting to vhost circleup |
| Invalid/default RabbitMQ credentials | PASS | Incorrect password and guest/guest rejected; user inventory contains only circleup_bootstrap |
| Certificate trust and hostname negatives | PASS | Untrusted certificate and wrong hostname raised certificate-verification errors |
| Plaintext AMQP unavailable | PASS | Peer TCP connection to 5672 failed |
| Queue declaration/publish/consume | PASS | Durable queue, publisher confirmation, persistent delivery, consume and ACK completed |
| RabbitMQ persistence | PASS | Confirmed persistent message survived a new container ID and was consumed; test queue deleted |
| Cleanup | PASS | No CU-008 Redis keys/test queues, disposable clients or tagged test images remained |
| Intended network only | PASS | Each service has only circleup_data_net; network Internal=true |
| No host ports published | PASS | Inspection shows no host port bindings for any of the three services |
| Unauthorized network rejected | PASS | Default-bridge client could reach neither service DNS names nor actual PostgreSQL/Redis/RabbitMQ container IP/port pairs |
| Restart policy and named volumes | PASS | unless-stopped; one dedicated named data volume per service |
| Secret generation/idempotence | PASS | Exact format validated; repeated setup preserved every existing password/key/certificate byte |
| CRLF/BOM/format rejection | PASS | Synthetic LF, CRLF, BOM and nonhex files rejected; valid 64-byte hex accepted |
| No credentials in metadata/arguments/logs | PASS | Container inspection and both log streams scanned against actual password values without printing evidence |
| No secrets tracked/staged or in changed files | PASS | Git secret-path check empty; ignored files confirmed; changed/new file contents scanned |
| Compose validation | PASS | config --quiet exited 0 |
| Repository smoke and syntax | PASS | Existing smoke script passed; Bash and Node syntax checks passed; Python client executed successfully |
| Staged/unstaged/new-file whitespace | PASS | Both Git whitespace commands passed; untracked files separately checked for trailing whitespace and final newline |
| Documentation and scope | PASS | Setup, shutdown, auth, persistence, networking, troubleshooting, security limitations and CU-011 handoff documented; local links resolve |

All required CU-008 criteria above passed. Whole-system T-10/T-01 through T-11,
application mTLS, cloud/staging, independent review and remote GitHub Actions are
NOT RUN or outside this task; these are not represented as passing CU-008 tests.

## Main commands and sanitized output

```text
node scripts/infra/bootstrap-secrets.mjs
  PASS: password format; existing credentials preserved
  PASS: RabbitMQ server certificate, hostname, validity and key match

docker compose -f infra/compose/compose.yaml config --quiet
  exit 0

docker compose -f infra/compose/compose.yaml up -d --no-deps redis rabbitmq
  Redis/RabbitMQ started; PostgreSQL not recreated

node scripts/infra/verify-infrastructure.mjs --recreate
  PASS: Redis authentication, operations and Streams
  PASS: RabbitMQ verified AMQPS, messaging and negative cases
  PASS: Redis key survived recreation and was removed
  PASS: RabbitMQ message survived recreation and was removed
  PASS: network/ports/volumes/restart policy and credential-free metadata/logs
  PASS: unauthorized DNS and direct-IP access rejected
  PASS: PostgreSQL local/cross-container SQL, wrong-password rejection
  PASS: original PostgreSQL container/volume preserved
  exit 0, including temporary-resource cleanup

bash -n scripts/ci/smoke.sh
bash scripts/ci/smoke.sh
git diff --check
git diff --cached --check
  all exit 0
```

The final Compose status showed all three services healthy, with only those
three containers attached to `circleup_data_net`. No host port was published.
The bootstrap guide contains the commands for repeating these checks.

## Problems, fixes and self-review

| Finding | Root cause | Resolution |
| --- | --- | --- |
| Docker not found on shell PATH | Per-user Docker Desktop installation | Used its verified full path; verifier detects it; documented PATH setup |
| Extra RabbitMQ Prometheus listener | Official non-management image enables exporter plugins | First verifier run failed on port 15692; explicit empty plugin list removed it; final listener/client checks passed |
| Windows password mismatch risk | CR/LF/BOM text-file transformations | Raw-byte generation and strict host/container validation; malformed-file negative checks passed |
| Nested PostgreSQL shell command failed | PowerShell/native argument quoting | Structured Node argv; final local/cross-container valid and invalid auth checks passed |
| Stale registry wording | CU-007 still described an empty services map | Updated only the infrastructure status and validation links |

Self-review covered correctness, security, maintainability and task boundaries.
Important code/configuration includes explanatory comments. Existing PostgreSQL
and CI definitions were preserved. Self-review is not independent approval.

## Remaining limitations and handoff

- Password/ACL bootstrap users are deliberately privileged; future workloads need
  scoped database roles, Redis ACL users and broker permissions.
- PostgreSQL and Redis are local-only without TLS. RabbitMQ has server-only TLS
  with a 30-day self-signed trust anchor, not CU-011's CA/service mTLS.
- Windows file modes may not protect bind-mounted secrets as on Linux; host ACLs
  and Docker access matter. Compose secrets are not an encrypted vault.
- Local volumes and AOF/persistent messages do not establish backup, crash-loss,
  restore, availability or production acceptance guarantees.
- Instructions were exercised on this Windows checkout, including new Redis and
  RabbitMQ volumes. A second clean Windows host was not tested.
- Git publication, PR/manual review and remote CI remain pending by instruction.

Suggested commit messages (not executed):

```text
feat(infra): bootstrap authenticated Redis and AMQPS RabbitMQ
test(infra): verify bootstrap authentication persistence and isolation
docs(infra): document local infrastructure setup and CU-008 evidence
```

Record `Refs: CU-008` in the commit body. A single focused commit is also suitable.

Concepts demonstrated: service DNS versus localhost, private bridge networks
versus host publishing, ACL authorization versus authentication, SCRAM TCP login,
server TLS trust/hostname verification versus mTLS, immutable image digests,
ephemeral containers versus persistent named volumes, AOF/fsync, durable queues,
persistent message delivery, publisher confirms, readiness checks, negative
testing and idempotent bootstrap without credential rotation.
