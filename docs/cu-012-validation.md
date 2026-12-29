# CU-012 validation record

Task: *Build shared Python gRPC skeleton, pinned dependencies, health checks and
error handling* (Platform, owner Pranesh). Implemented in
[packages/circleup-grpc](../packages/circleup-grpc/README.md).

## Delivered

| Area | Implementation |
| --- | --- |
| gRPC skeleton | `GrpcService` / `run()` (`grpc.aio`). Settings are validated against the ADR-001 port registry, and `50053` is always refused. Concurrency and message size are bounded, keepalive is configured, and SO_REUSEPORT is disabled |
| Transport security | Mutual TLS is mandatory and uses the CU-011 `/run/secrets` layout. TLS material is loaded before a port is bound. There is no plaintext mode |
| Workload authorization | URI SAN allowlist (`CIRCLEUP_ALLOWED_PEERS`, default `api-gateway`). A URI from a foreign trust domain or a missing URI gives `UNAUTHENTICATED`. A workload not on the list gives `PERMISSION_DENIED` |
| Health checks | Standard `grpc.health.v1` at the overall, service and per-servicer level. `NOT_SERVING` is reported before the grace-period drain. Probe CLI `python -m circleup_grpc.health_probe` exits 0/1/2 |
| Error handling | `ServiceError` hierarchy mapped to status codes, with the reason in `circleup-error-reason`. Unexpected exceptions become a generic `INTERNAL` carrying the request ID, and the traceback is logged on the server only |
| Observability | Request IDs are validated or generated, echoed back and propagated. JSON access logs contain no payloads |
| Pinned dependencies | Universal SHA-256 hash locks for runtime and dev dependencies. Installs are wheel-only with `--require-hashes` |
| CI | [ci-grpc-platform.yml](../.github/workflows/ci-grpc-platform.yml): Python 3.12 and 3.13 on Ubuntu, with actions pinned to verified tag SHAs |

## Verification (local, 22 December 2026)

```powershell
node scripts/platform/test-grpc-platform.mjs -q   # 51 passed
bash scripts/ci/smoke.sh                           # passed
```

The suite ran in the CU-011-pinned `python:3.13-alpine` image. The container
ran as UID 65534 with all capabilities dropped, a read-only root and the
repository mounted read-only. It covers:

- mTLS rejection of a missing, untrusted or foreign-domain client certificate,
  an untrusted server CA, a wrong server name, and plaintext.
- Allowlist acceptance and denial.
- Health checks, including graceful-shutdown `NOT_SERVING` and in-flight draining.
- Unary and streaming error mapping, the explicit-abort pass-through, and
  non-leakage of internal exception text.
- Deadlines, request IDs, structured logs and configuration validation.
- Consistency of the registry with `infra/pki/identities.json` and `services/`.

`test_cu011_pki.py` ran (it was not skipped) against this checkout's real
CU-011 RSA workload certificates. It showed that `api-gateway` is admitted and
`expense-svc` is denied with `PEER_NOT_AUTHORIZED`.

### Host finding: loopback TLS interception

On the development Windows host, every loopback TLS handshake failed with
`unable to get local issuer certificate`. This includes a bare gRPC server and
Python's standard `ssl` module, using either the test PKI or the CU-011 PKI.
OpenSSL verified the same certificate chains successfully. AVG Antivirus
injects TLS interception into the environment (an `SSLKEYLOGFILE` pointing at
an AVG filter driver, and an AVG CA in `NODE_EXTRA_CA_CERTS`). The project code
is not the cause. Local test runs therefore use the container runner. No
security product settings were changed. The same interception also blocks `uv`
from reaching PyPI unless `UV_NATIVE_TLS=1` is set.

## Not claimed

- Remote CI success, until the workflow has run on GitHub.
- Domain protobuf contracts or servicers.
- Actor/job authorization.
- Dockerfiles or entrypoints (CU-013).
- Per-service peer allowlists beyond the documented default.
- Production secret delivery.
- T-10/T-11 acceptance.
