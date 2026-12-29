# Local certificate authority and mutual TLS (CU-011)

CU-011 implements offline local certificate generation, unique workload
certificates, restricted Compose secret mounts and tested TLS client/server
authentication. The shared gRPC server skeleton that consumes this layout is
[CU-012's circleup-grpc package](../packages/circleup-grpc/README.md); actor/job
authorization remains later work. TLS probes do not implement domain services.

The [identity inventory](../infra/pki/identities.json) includes the eight approved
domain services, API gateway, location worker, RabbitMQ, PostgreSQL, Redis and a
dedicated infrastructure verifier. These supporting identities are not extra domain services.
Each receives a separate RSA key, DNS SAN and
`spiffe://circleup.local/<workload>` URI SAN. A URI SAN is an identity convention;
this setup does not deploy a SPIFFE control plane.

## Generate and validate

Requires Node.js and OpenSSL. Windows defaults to Git's bundled OpenSSL at
`C:/Program Files/Git/usr/bin/openssl.exe`; set `OPENSSL_BIN` to an existing
alternative executable if needed. No provider connection or dependency download
is used during certificate generation.

```powershell
# Preserves existing passwords and an existing valid PKI.
node scripts/infra/bootstrap-secrets.mjs

# PKI only; useful for an isolated test/CI checkout.
node scripts/infra/pki.mjs generate
node scripts/infra/pki.mjs validate
```

Material lives under the already ignored `infra/compose/secrets/pki/`:

| Path | Purpose | Runtime distribution |
| --- | --- | --- |
| `authority/ca.key` | AES-encrypted RSA-3072 signing key | Never mount |
| `authority/ca.pass` | Random local signing passphrase | Never mount |
| `runtime/ca.crt` | Public development trust anchor | Approved clients/servers |
| `runtime/<workload>/tls.crt` | Unique 30-day leaf certificate | Owning workload |
| `runtime/<workload>/tls.key` | Unique RSA-2048 private key | Owning workload only |
| `manifest.json` | Public fingerprints and expiry inventory | Local verification |
| `fixtures/` | Untrusted negative-test identity | Test clients only |

The CA is valid for 365 days, has a critical path-length-zero CA constraint and
certificate-signing usage. Leaves have critical `CA:FALSE`, DNS/URI identities,
server/client TLS usages and subject/authority key identifiers. Validation checks
the strict OpenSSL chain, both TLS purposes, validity, hostname, key matching,
unique public keys and manifest fingerprints. Existing incomplete, expired or
invalid material fails; generation never silently overwrites it.

When the inventory gains an identity, `generate` adds only the missing key and
certificate, signed by the existing CA. It first validates everything that exists and
never writes to it. It needs the `authority/` folder; without it, it stops and names the
missing identity. Adding identities does not extend the 30 days of existing
certificates. `node scripts/infra/test-pki.mjs` checks this on a temporary copy.

"Offline" means a local signing operation with no network CA endpoint and no
signing credentials in containers. The authority and passphrase initially reside
on this development host; that is not an air-gapped vault. Keep the authority
directory protected and separately encrypted/offline when not signing. POSIX
files/directories are created with 0600/0700 permissions. On Windows the generator
restricts the new PKI directory to the current account using an inheritable NTFS
ACL before writing keys. Native ACL readback also confirmed owner-only access for
this checkout's PKI and private LiveKit configuration; `chmod` alone does not
establish an equivalent Windows ACL.
No host trust store is changed and no production PKI is created.

## Service secret mounts and handshake verification

```powershell
node scripts/infra/verify-mtls.mjs
```

The [isolated Compose probes](../infra/compose/mtls-test.yaml) use the pinned
Python 3.13 Alpine image and their own `circleup-mtls` project/internal network.
Pull the exact image in that file if it is not cached. No host port or data
volume is created. Each server mounts only its own leaf/key and the public CA,
read-only. The test client alone mounts the gateway and negative-test identities.
The CA signing directory is never mounted. On Linux the verifier runs probes as
the invoking user's UID/GID because
file-backed secrets retain the host file owner. This lets non-root CI runners
read their own 0600 private keys with all capabilities dropped. Windows Docker
Desktop uses 0:0. Read-only roots/mounts and no-new-privileges remain enabled.
Production workload users/secret delivery remain a deployment concern.

Every server has a readiness check; the verifier waits for healthy listeners
before inspecting mounts or starting the client. On failure it captures probe
status and startup logs before cleanup, including exited containers. It never
passes an empty container ID to Docker inspect.

`node scripts/infra/test-mtls-permissions.mjs` reproduces the Linux ownership
case in a disposable native Linux volume, including on Windows. A 1001-owned
0600 leaf key must fail for capability-free root and load for UID 1001 with
capabilities still dropped. Only a leaf certificate/key is copied; the volume is
removed in `finally`. CI runs this regression alongside the full handshake suite.
See [Docker's file-backed secret behavior](https://docs.docker.com/reference/compose-file/container-spec/#secrets).

For every domain service the suite checks:

- Verified server identity and gateway client-certificate handshake.
- Rejection of missing client certificates, untrusted client certificates,
  untrusted server trust anchors, wrong server names and plaintext requests.
- Denial of a CA-trusted workload whose URI identity is outside the probe policy.
- Actual read-only secret mounts, private network and absence of published ports.

The probe's URI allowlist permits only `api-gateway`. It demonstrates that
certificate trust alone is insufficient authorization; future domain services
need their actual peer allowlists plus authenticated actor/job checks. The probes
use the reserved service ports inside their isolated network. They do not reserve
or assign 50053, implement gRPC or change the eight-service boundary.

The verifier refuses an existing probe stack and removes only the exact isolated
project it started. No existing CircleUp infrastructure is recreated by this test.
CI repeats this suite through
[ci-mtls.yml](../.github/workflows/ci-mtls.yml); remote CI results must be verified
after the workflow reaches GitHub.

## RabbitMQ migration and regression checks

The main [Compose runtime](../infra/compose/compose.yaml) now gives RabbitMQ its
own CA-issued certificate/key and the public CA. RabbitMQ requires `verify_peer`
and `fail_if_no_peer_cert = true`. Plaintext AMQP remains disabled; clients still
need their broker username/password and appropriate vhost permissions. Trust in
the CA does not map a certificate automatically to a privileged RabbitMQ user.

```powershell
# Applies the new mounts/TLS settings; persistent messages/passwords are retained.
docker compose -f infra/compose/compose.yaml up -d --no-deps rabbitmq

# Existing regression suite: briefly recreates Redis and RabbitMQ only.
node scripts/infra/verify-infrastructure.mjs --recreate
```

The verifier uses only the `infra-verifier` certificate, existing bootstrap
password and public CA. Its untrusted fixture is for negative tests. Application
clients must receive their own identities and restricted broker users; they must
not reuse the verifier's identity or bootstrap password. Old
`rabbitmq-server.crt/key` files are preserved but no longer mounted or trusted.
The migration retains all database volumes and credentials and never requires
deleting PostgreSQL, Redis or RabbitMQ data.

## Expiry, replacement and compromise

Run validation before startup. Leaf rotation is deliberate: stop affected local
clients, preserve the current ignored PKI as an explicitly named private backup,
generate a replacement, redistribute the public CA/leaves and recreate affected
containers, then rerun both suites. Replacing the whole PKI replaces its CA, so
all clients must change trust together. Verify resolved source/destination paths
before moving any secret directory. Never remove data volumes to rotate TLS.

This local baseline has no online issuance, CRL/OCSP or automatic reload. A leaked
leaf therefore requires replacement of the local trust set and disconnection of
existing clients; expiry alone does not revoke an active session. Production
issuance, revocation, rotation and per-method authorization need separate design.
See the [validation record](cu-010-011-validation.md) for executed evidence.
