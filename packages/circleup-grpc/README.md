# circleup-grpc: shared Python gRPC platform (CU-012)

This package is the common gRPC server skeleton for the eight CircleUp domain
services listed in [ADR-001](../../docs/adr/README.md). It handles the work every
service needs before it has any domain RPCs:

- **Server lifecycle.** A `grpc.aio` server bound to the registry port. It loads
  TLS material eagerly, has bounded concurrency and message size, and shuts down
  gracefully on SIGTERM/SIGINT.
- **Transport security.** Mutual TLS is always on and uses the
  [CU-011](../../docs/local-mtls.md) secret layout. There is no plaintext or
  server-only TLS mode.
- **Workload authorization.** The caller's `spiffe://circleup.local/<workload>`
  URI SAN must be on the service's allowlist. A certificate signed by the CA is
  not enough on its own.
- **Health checks.** The standard `grpc.health.v1.Health` service, plus a
  container probe CLI.
- **Error handling.** A domain error model mapped to gRPC status codes, with a
  stable machine-readable reason. Unexpected exceptions never reach the caller.
- **Observability.** Request-ID correlation and structured JSON access logs.
  Logs never contain payloads.
- **Pinned dependencies.** Lockfiles pin every package to an exact version and
  SHA-256 hash, for every platform.

The package does not define domain protobuf contracts, actor/job authorization,
Dockerfiles or service entrypoints. Those belong to later tasks (CU-013 covers
Dockerfiles and entrypoints).

## Using it in a domain service

```python
from circleup_grpc import run, NotFound
from circleup.group.v1 import group_pb2_grpc  # generated in a later task


class GroupService(group_pb2_grpc.GroupServiceServicer):
    async def GetGroup(self, request, context):
        group = await self.repo.find(request.group_id)
        if group is None:
            raise NotFound("Group not found")  # -> NOT_FOUND, reason NOT_FOUND
        return group.to_proto()


if __name__ == "__main__":
    run(
        [lambda server: group_pb2_grpc.add_GroupServiceServicer_to_server(GroupService(), server)],
        service_names=["circleup.group.v1.GroupService"],
    )
```

`run()` reads the settings below, configures JSON logging, and serves until it
receives SIGTERM or SIGINT. Each name in `service_names` gets its own health
status.

## Configuration (environment)

| Variable | Default | Notes |
| --- | --- | --- |
| `CIRCLEUP_SERVICE_NAME` | required | One of the eight services, e.g. `group-svc` |
| `CIRCLEUP_GRPC_PORT` | registry port | Must equal the registry port. `50053` is always refused |
| `CIRCLEUP_GRPC_BIND_HOST` | `0.0.0.0` | Ports stay private through Compose networking |
| `CIRCLEUP_TLS_DIR` | `/run/secrets` | Contains `ca.crt`, `tls.crt`, `tls.key` |
| `CIRCLEUP_ALLOWED_PEERS` | `api-gateway` | Comma-separated caller workloads, e.g. `api-gateway,location-worker` |
| `CIRCLEUP_GRPC_SHUTDOWN_GRACE_SECONDS` | `10` | (0, 60]. Time allowed for in-flight RPCs to finish |
| `CIRCLEUP_GRPC_MAX_CONCURRENT_RPCS` | `256` | Calls above this limit get `RESOURCE_EXHAUSTED` |
| `CIRCLEUP_GRPC_MAX_MESSAGE_BYTES` | `4194304` | Media bytes never travel over gRPC (ADR-001 data paths) |
| `CIRCLEUP_LOG_LEVEL` | `INFO` | `DEBUG`, `INFO`, `WARNING`, `ERROR` |
| `CIRCLEUP_LOG_FORMAT` | `json` | `text` for local reading |

Invalid configuration raises `ConfigurationError` before any port is bound.
This includes an unknown service, the wrong port, unknown or self-referencing
peers, and missing or non-PEM TLS files. Error messages name the file but never
print its content.

## Authorization policy

1. **Transport.** The client must present a certificate signed by the CircleUp
   CA, and the server certificate must match the service DNS name.
2. **Domain methods.** The peer must carry exactly one CircleUp URI SAN, and that
   workload must be on `CIRCLEUP_ALLOWED_PEERS`.
   - No URI SAN, or a URI from another trust domain: `UNAUTHENTICATED` with
     reason `PEER_IDENTITY_MISSING`.
   - A URI SAN for a workload not on the allowlist: `PERMISSION_DENIED` with
     reason `PEER_NOT_AUTHORIZED`.
3. **Health methods.** Open to any CA-verified workload, so a container can probe
   itself with its own identity.
4. **Actor and job authorization.** This layer does not check them. Each handler
   must still check the authenticated actor or job against its domain rules.

## Error model

Raise one of these from a handler. The `message` is returned to the calling
workload, so it must not contain secrets or personal data.

| Exception | Status | Default reason |
| --- | --- | --- |
| `InvalidArgument` | `INVALID_ARGUMENT` | `INVALID_ARGUMENT` |
| `NotFound` | `NOT_FOUND` | `NOT_FOUND` |
| `AlreadyExists` | `ALREADY_EXISTS` | `ALREADY_EXISTS` |
| `Unauthenticated` | `UNAUTHENTICATED` | `UNAUTHENTICATED` |
| `PermissionDenied` | `PERMISSION_DENIED` | `PERMISSION_DENIED` |
| `FailedPrecondition` | `FAILED_PRECONDITION` | `FAILED_PRECONDITION` |
| `Conflict` | `ABORTED` | `CONFLICT` |
| `ResourceExhausted` | `RESOURCE_EXHAUSTED` | `RESOURCE_EXHAUSTED` |
| `Unavailable` | `UNAVAILABLE` | `UNAVAILABLE` |
| `DeadlineExceeded` | `DEADLINE_EXCEEDED` | `DEADLINE_EXCEEDED` |

Pass `reason="STORAGE_QUOTA_EXCEEDED"` (UPPER_SNAKE_CASE) to give a specific
reason. The reason travels in the `circleup-error-reason` trailing metadata;
read it on the client with `circleup_grpc.error_reason(rpc_error)`.

Any other exception is logged on the server with its traceback and returned as
`INTERNAL` / `Internal error (request_id=...)`. Calls to `context.abort()` and
client cancellations pass through unchanged.

## Request IDs and logs

The server accepts an incoming `x-request-id` that matches `[A-Za-z0-9._-]{1,128}`.
If the ID is missing or doesn't match, it generates one. Every response echoes
the ID in trailing metadata, and error messages include it. For downstream calls,
use `outgoing_metadata()` to propagate the ID.

Each RPC writes one `rpc completed` log line with the method, peer workload,
status, duration and error reason. Request payloads, other metadata,
certificates and keys are never logged.

## Calling another service

```python
from circleup_grpc import TlsMaterial, secure_channel, outgoing_metadata, DEFAULT_TIMEOUT_SECONDS

tls = TlsMaterial.from_dir(Path("/run/secrets"))
async with secure_channel("group-svc", tls) as channel:  # group-svc:50052, verified name
    stub = GroupServiceStub(channel)
    await stub.GetGroup(request, timeout=DEFAULT_TIMEOUT_SECONDS, metadata=outgoing_metadata())
```

Always pass a deadline.

## Health probe

```sh
python -m circleup_grpc.health_probe            # whole server
python -m circleup_grpc.health_probe --service circleup.group.v1.GroupService
```

The probe uses the same `CIRCLEUP_*` environment as the service and connects to
`127.0.0.1:<registry port>` with the workload's own certificate. It still checks
the server certificate against the service name. Exit codes: `0` SERVING, `1`
not serving or unreachable, `2` misconfigured. During graceful shutdown every
status turns `NOT_SERVING` before the server drains in-flight calls.

## Dependencies

- `requirements.in` lists the direct runtime dependencies.
- `requirements-dev.in` adds the test-only tools.
- `pyproject.toml` declares compatible version ranges.
- The `*.lock.txt` files pin exact versions and SHA-256 hashes for every
  platform, Python 3.12 and later. Install only from these locks, with
  `--require-hashes --only-binary=:all:`.

Current runtime pins: `grpcio==1.86.1`, `grpcio-health-checking==1.86.1`,
`protobuf==7.37.1`. Regenerate after editing an `.in` file:

```sh
cd packages/circleup-grpc
uv pip compile requirements.in --universal --python-version 3.12 --generate-hashes --no-header -o requirements.lock.txt
uv pip compile requirements-dev.in --universal --python-version 3.12 --generate-hashes --no-header -o requirements-dev.lock.txt
```

## Tests

The tests start real servers on loopback and use a throwaway PKI generated by
`cryptography`. They cover:

- mTLS positive and negative cases: missing, untrusted or foreign-domain client
  certificates, an untrusted server CA, a wrong server name, and plaintext.
- Allowlist authorization.
- Health, including the `NOT_SERVING` state and in-flight draining during
  graceful shutdown.
- Status mapping for unary and streaming calls, and non-leakage of internal
  errors.
- Deadlines, request IDs, structured logs, configuration validation, and
  registry consistency with the PKI inventory and the `services/` folders.
- If the CU-011 PKI has been generated locally, one further test runs against
  the real workload certificates.

```sh
# Recommended locally: runs in the pinned CU-011 Linux image, repository mounted read-only.
node scripts/platform/test-grpc-platform.mjs -q

# Natively (needs a host that does not intercept loopback TLS):
python -m venv .venv && .venv/bin/pip install --only-binary=:all: --require-hashes -r requirements-dev.lock.txt
.venv/bin/python -m pytest
```

On Windows hosts with AVG Web Shield (and possibly similar products), loopback
TLS is intercepted. Every handshake there fails with `unable to get local issuer
certificate`, even with Python's standard `ssl` module. Use the container runner.
CI runs natively on Ubuntu with Python 3.12 and 3.13
([ci-grpc-platform.yml](../../.github/workflows/ci-grpc-platform.yml)).
