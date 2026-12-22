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
   - A workload that the contract does not name for this method: the same error.
     Public methods accept only the gateway. An internal method accepts only the
     workloads in its `(circleup.common.v1.callers)` option.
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
from circleup.group.v1 import group_pb2, group_pb2_grpc
from circleup_grpc import TlsMaterial, secure_channel

channel = secure_channel("group-svc", TlsMaterial.from_dir(Path("/run/secrets")))  # reuse it
reply = await group_pb2_grpc.GroupServiceStub(channel).Authorize(
    group_pb2.AuthorizeRequest(account_id=..., group_id=..., action=...))
```

The channel applies this policy to every call (CU-019):

| Concern | Behaviour |
| --- | --- |
| Deadline | 5 seconds unless the call sets `timeout`. Never later than the deadline of the RPC being served |
| Retries | Only methods marked `NO_SIDE_EFFECTS` in the contract, only on `UNAVAILABLE`, at most 3 tries, inside the deadline |
| Context | Request ID, actor, idempotency key and W3C trace context are passed on |
| Streams | No default deadline; set `timeout` if the stream should end |

The caller must be listed for the target in `SERVICE_PEERS`
([registry.py](src/circleup_grpc/registry.py)) and for the method in its contract.

`current_actor()` returns the account a request acts for and raises
`Unauthenticated` if there is none. Work that must outlive the RPC inherits its
deadline; start it in a new `contextvars.Context()`.

## Startup and shutdown resources

Pass `lifespan=` to `run()` for an engine, channel or background task:

```python
@asynccontextmanager
async def lifespan():
    engine = create_engine(DatabaseSettings.from_env())
    yield
    await engine.dispose()
```

It is entered before the port is bound and left after in-flight calls finish.

## Tracing

Logs include `trace_id` and `span_id`. Spans are exported over OTLP only if
`OTEL_EXPORTER_OTLP_ENDPOINT` is set. They contain method, status and workload names
only.

## Testing with real mTLS

`pytest_plugins = ["circleup_grpc.testing"]` gives a `pki` fixture and the helpers
`serve()` and `client_tls()`. Use them to run a fake of another service.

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

- `requirements.in` lists the direct runtime dependencies; `requirements.lock.txt`
  pins exact versions and SHA-256 hashes for every platform.
- The root `requirements-dev.in` and its lock hold the test, lint, type-check and
  code-generation tools for the whole backend.
- A service's own extras go in `services/<service>/requirements.in`. They are
  installed separately in that service's image, constrained to the shared
  versions, so no other service is affected.

Regenerate after editing an `.in` file (needs `uv`):

```sh
node scripts/deps/lock.mjs            # everything
node scripts/deps/lock.mjs media-svc  # one service's extras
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
# Recommended locally: pinned Linux container, repository mounted read-only.
node scripts/test/run.mjs                          # every Python target
node scripts/test/run.mjs packages/circleup-grpc   # this package only
```

On Windows hosts with AVG Web Shield (and possibly similar products), loopback
TLS is intercepted. Every handshake there fails with `unable to get local issuer
certificate`, even with Python's standard `ssl` module. Use the container runner.
CI runs natively on Ubuntu with Python 3.12 and 3.13
([ci-pull-request.yml](../../.github/workflows/ci-pull-request.yml)).
