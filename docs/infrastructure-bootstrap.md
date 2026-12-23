# Local infrastructure bootstrap (CU-008)

This guide covers the local PostgreSQL, Redis and RabbitMQ runtimes in
[Compose](../infra/compose/compose.yaml). Follow the
[network/port registry](compose-network-and-ports.md) and
[approved ADRs](adr/README.md). This is a development setup, not a deployment,
backup, availability or application acceptance claim. CU-009/CU-010 provider
setup remains separate. [CU-011](local-mtls.md) now supplies the offline CA,
unique workload certificates and required RabbitMQ client certificates.
See the [CU-008 validation record](cu-008-validation.md) for the executed results,
resolved findings and manual-review handoff.

## Prerequisites and image pins

Use Docker Desktop with its Linux Engine running, Docker Compose, Node.js 22
and Git Bash. OpenSSL 3 is required for first-time local CA/workload certificate
generation; Git for Windows includes it. `OPENSSL_BIN` may specify another
OpenSSL executable. `DOCKER_BIN` may specify the Docker executable for the
verifier, which also detects the per-user Docker Desktop installation on Windows.

If `docker` is missing from a PowerShell session's PATH after installing Docker
Desktop per-user, add its existing directory for that session:

```powershell
$env:Path = "$env:LOCALAPPDATA\Programs\DockerDesktop\resources\bin;$env:Path"
docker version
docker compose version
```

No permanent Python/AMQP packages are installed on the host or in application
services. The verifier builds a disposable Python client image with Pika 1.3.2.
Initial image/client downloads require internet access and local disk space.

The official images were pulled, their digests inspected and these binary
versions executed during CU-008:

| Service | Verified version | Pinned image digest |
| --- | --- | --- |
| PostgreSQL (existing implementation) | 16.14, Alpine | `sha256:57c72fd2a128e416c7fcc499958864df5301e940bca0a56f58fddf30ffc07777` |
| Redis | 7.4.12, Alpine | `sha256:7f7d30b7fdd09467bac58198a1f166dd69789d348d4fe859cccb20e0cf287fbe` |
| RabbitMQ | 4.4.2, Alpine, non-management | `sha256:7238c0fb55d0f18f338b675113e8d09222a2bf9749cd3bccc74e88a8fae99151` |

Object storage for photos starts with the `services` or `storage` profile. Its images and setup are in
[local object storage](local-object-storage.md).

RabbitMQ 4.4 is community-supported according to the
[official release information](https://www.rabbitmq.com/release-information)
checked for this bootstrap. Image updates need a deliberate pin change and
revalidation; floating tags must not silently replace a tested runtime.

The disposable client base is `python:3.13-alpine` pinned to
`sha256:2dafa4c95926379dcc636436837cce19e084c7c42cf65f141e011529febca06e`.
This image is tooling, not an additional application service.

## Responsibilities, network and data

| Compose service | Responsibility | Private listener | Persistent volume |
| --- | --- | --- | --- |
| `postgres` | Initial shared database server hosting the eight [service databases](service-databases.md) (CU-014) | 5432/TCP | `circleup_postgres_data` |
| `redis` | Cache, rate-limit/location state, Streams and live fanout | 6379/TCP | `circleup_redis_data` |
| `rabbitmq` | Durable asynchronous broker for later outbox publishers/consumers | 5671/TCP, AMQPS | `circleup_rabbitmq_data` |

All three join only the internal `circleup_data_net` bridge. None publishes a
host port. Use service DNS names from authorized containers. Compose networks
are coarse boundaries, not workload authorization: a Docker administrator can
attach another container, read secrets or inspect process memory.

Redis enables AOF with `appendfsync always`: a write is on disk before Redis answers.
The persistence test explicitly waits for local AOF fsync before recreation.
RabbitMQ uses a stable single-node name (`rabbit@localhost`) and hostname
`rabbitmq`; its volume retains queues, messages, credentials and Erlang cookie.
Publisher confirmations plus durable queues/persistent messages are tested.
Neither mechanism is a backup or proof of production durability.

All services use `unless-stopped`. Generated Redis ACL and RabbitMQ sensitive
configuration/key copies live on tmpfs, separate from persistent application data.

## Secrets and the Windows newline fix

From the repository root:

```bash
# Generate only missing files; validate existing passwords and certificates.
node scripts/infra/bootstrap-secrets.mjs
```

The script uses cryptographically secure random bytes and exclusive file
creation. It preserves the existing PostgreSQL password and generates missing
`postgres_password.txt`, `redis_password.txt` and `rabbitmq_password.txt` under
the already ignored `infra/compose/secrets/` directory. Each password is exactly
64 lowercase hexadecimal ASCII bytes, with no BOM, CR or LF. Values are never
printed. Repeating setup validates existing material instead of rotating it.

Windows text writers can append CRLF or a BOM. A trailing LF may be stripped by
shell command substitution while a CR remains, causing two programs to use
different passwords. Setup writes raw bytes; runtime wrappers check exact byte
length and hexadecimal format before reading. A malformed existing file fails
without being changed. Do not use `echo`, `Set-Content` or an editor to rewrite
existing credentials. Secret-file changes do not reset PostgreSQL or RabbitMQ
credentials already initialized in their persistent volumes.

Keep this directory outside Git; never force-add it. Generated certificate and
key files are ignored too. Local Compose file secrets are read-only mounts, not
an encrypted vault. Unix file modes are requested, but Windows bind mounts may
not honor those modes; restrict the host directory with Windows ACLs and protect
Docker access. Runtime leaf keys remain unencrypted on local disk for unattended
startup; the offline CA signing key is encrypted and never mounted. Do not copy this setup to a remote environment.

## Authentication and RabbitMQ mutual TLS

PostgreSQL retains the existing `circleup_admin`, file secret, SCRAM-SHA-256 TCP
authentication, volume and health check. Its bootstrap administrator is not an
application role. [CU-014](service-databases.md) provisions the eight isolated
service databases with separate migration and runtime roles.

Redis disables the default user and creates its users from SHA-256 password hashes
in a private generated ACL file. `circleup_bootstrap` has all permissions and is for
administration by hand; no workload has its password. Location, its worker and the
health check each have their own user with only the commands and keys they need.
The health check loads its password inside the container, never from Compose
environment or argv. PostgreSQL and Redis accept only TLS from the network. Users,
access rules, upgrade and rollback: [private data security](private-data-security.md).

RabbitMQ accepts password-authenticated AMQPS on 5671 and disables plaintext
5672. Management, Prometheus and other optional plugins are explicitly disabled.
The upstream non-management image still enables Prometheus by default; relying
only on its tag would leave an unnecessary HTTP listener. Erlang distribution
and EPMD are restricted to loopback for cookie-authenticated local CLI tools.

The RabbitMQ bootstrap user is `circleup_bootstrap`, with broad bootstrap
permissions in vhost `circleup`. Fresh initialization creates no `guest` user.
Do not use this account in application clients. Each service has its own user and
password file, `<service>_broker_password.txt`, created by the same setup script and
applied with `node scripts/infra/provision-broker.mjs` once RabbitMQ runs. See
[broker access](domain-events.md#broker-access). Passwords are read from
secret files into private generated configuration, never Compose YAML, container
environment or process arguments.

CU-011 replaces the original self-signed server-only trust anchor with the
[offline local CA and unique certificates](local-mtls.md). RabbitMQ requires a
trusted client certificate and verifies its chain, in addition to the existing
password/vhost authentication. Clients must trust `pki/runtime/ca.crt`, present
their own certificate/key and verify the hostname `rabbitmq`. No certificate or
CA is added to the host's global trust store.

`bootstrap-secrets.mjs` now generates/validates the PKI while preserving existing
passwords. Existing `rabbitmq-server.crt/key` files are retained but unused. To
apply the new secret mounts to an existing container, run
`docker compose -f infra/compose/compose.yaml up -d --no-deps rabbitmq`.
Do not delete its persistent volume or reset passwords. The verifier uses a
dedicated `infra-verifier` identity and tests both missing and untrusted client
certificate rejection. CA signing credentials never enter containers.

## Startup, health and shutdown

From the repository root, after secret setup:

```bash
docker compose -f infra/compose/compose.yaml config --quiet
docker compose -f infra/compose/compose.yaml up -d
docker compose -f infra/compose/compose.yaml ps

# On an existing PostgreSQL checkout, start only the new services.
docker compose -f infra/compose/compose.yaml up -d --no-deps redis rabbitmq

# Meaningful local health checks without printing passwords.
docker compose -f infra/compose/compose.yaml exec -T redis sh /etc/circleup/redis-healthcheck.sh
docker compose -f infra/compose/compose.yaml exec -T rabbitmq rabbitmq-diagnostics -q check_running
docker compose -f infra/compose/compose.yaml exec -T rabbitmq rabbitmq-diagnostics -q check_port_connectivity
docker compose -f infra/compose/compose.yaml exec -T rabbitmq rabbitmq-diagnostics -q listeners

# Stop containers while retaining them and all persistent volumes.
docker compose -f infra/compose/compose.yaml stop

# Remove this project's containers/networks; named volumes are retained.
docker compose -f infra/compose/compose.yaml down
```

Never add `--volumes`/`-v` to `down` for ordinary shutdown. Never prune Docker
globally. Do not delete or reset the PostgreSQL volume to fix authentication.
Container `EXPOSE` metadata may list unused ports; only actual listener checks
and empty host `PortBindings` demonstrate the running configuration.

## Reproducible acceptance checks

With all three services healthy:

```bash
# Briefly recreates only Redis and RabbitMQ, retaining their named volumes.
# Do not run during another developer's use of those services.
node scripts/infra/verify-infrastructure.mjs --recreate

bash -n scripts/ci/smoke.sh
bash scripts/ci/smoke.sh
git diff --check
git diff --cached --check
```

The verifier fails on unexpected results; it does not hide a missing Docker
Engine, failed TLS check or failed cleanup. It builds a uniquely tagged test image,
runs read-only disposable clients and removes its image/container afterward.
Keys/queues use a unique `cu008_` prefix and are removed on success or failure.
Each client mounts only the credential/certificate needed for its test; the
unauthorized-network client receives none. The verifier never deletes volumes.

Coverage includes authenticated Redis PING/SET/GET/DEL and Streams operations,
unauthenticated/wrong-password rejection, trusted hostname-verified AMQPS,
invalid/guest credential rejection, untrusted-certificate/wrong-host rejection,
disabled plaintext/HTTP/distribution access from peer containers, queue
declaration, confirmed publishing, consumption and ACK, both persistence checks,
network membership, no host publication and unchanged PostgreSQL container/volume
with local/cross-container authenticated SQL and wrong-password rejection.
Default-bridge clients test both service DNS and direct
container IPs; DNS failure alone does not count as isolation proof. Container
metadata and both log streams are checked for plaintext password disclosure
without printing the evidence.

If verification is interrupted, rerun it and inspect for abandoned `cu008_` keys
or queues from the interrupted run; remove only those identified test resources.
The script reports cleanup failures and the resource prefix. Never run a global
cache flush, delete unrelated queues or remove a whole data volume as cleanup.

## Troubleshooting and remaining limitations

- **Docker command missing:** use the installed CLI path or repair this shell's
  PATH. A working CLI does not prove the Engine is running.
- **Docker Engine pipe missing:** start Docker Desktop in Linux-container mode;
  do not rewrite working Compose configuration to bypass an unavailable Engine.
- **Redis auth fails:** validate the unchanged 64-byte file and disabled-default
  ACL behavior. Never paste passwords into CLI arguments or diagnostic reports.
- **RabbitMQ auth fails after file replacement:** the broker persists users;
  changing a secret file is not password rotation. For a service's user, run
  `provision-broker.mjs` again. For the bootstrap user, restore the matching secret
  or perform an explicitly reviewed credential rotation; retain the volume.
- **TLS fails:** check certificate validity, `rabbitmq` SAN, correct trust file
  and matching key. Connect using service DNS, not an IP with an unmatched name.
- **Broker unhealthy:** inspect listener checks, permissions, disk space and
  sanitized logs. Its single-node loopback distribution is deliberate, not a
  clustering configuration.
- **Isolation test fails:** inspect actual network membership, direct-IP routing
  and Docker firewall behavior. Do not call a DNS-only failure a passing test.
- **Recreation loses data:** check the mounted named volume, AOF fsync, durable
  queue, delivery mode and publisher confirmation before making durability claims.

No business services, cloud resources, deployment automation, CA or client mTLS
are implemented here. No backup/restore, HA or production security/capacity gate
is satisfied. Full architecture T-10 and acceptance T-01 through T-11 retain their
existing NOT RUN status; scoped infrastructure test evidence is narrower.

References: [Redis ACLs](https://redis.io/docs/latest/operate/oss_and_stack/management/security/acl/),
[RabbitMQ TLS](https://www.rabbitmq.com/docs/ssl),
[RabbitMQ networking](https://www.rabbitmq.com/docs/networking).
