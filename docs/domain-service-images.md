# Domain service images and entrypoints (CU-013)

Each of the eight domain services in [ADR-001](adr/README.md) now has its own
container image and process entrypoint, built on the shared
[CU-012 gRPC platform](../packages/circleup-grpc/README.md). The services
expose only standard gRPC health until CU-016 adds their protobuf contracts.

## Layout

```text
services/<service>/
  Dockerfile                   # image definition; build context is the repository root
  src/<service_pkg>/__init__.py  # SERVICE_NAME and the service's responsibility
  src/<service_pkg>/__main__.py  # `python -m <service_pkg>`: REGISTRARS, SERVICE_NAMES, main()
```

`<service_pkg>` is the service name with `_` in place of `-` (e.g.
`group-svc` becomes `group_svc`). When CU-016 adds contracts, a service adds
its servicer to `REGISTRARS` and its full gRPC service name to `SERVICE_NAMES`.
The second step gives the servicer its own health status. Nothing else in the
entrypoint changes.

A Python dependency that only one service needs goes in its own
`requirements.in`; run `node scripts/deps/lock.mjs <service>` afterwards. Tests go
in `services/<service>/tests` and are found automatically by
`node scripts/test/run.mjs`.

Each entrypoint calls `run(..., expected_service=SERVICE_NAME)`, which pins the
image to one service. A container started with another `CIRCLEUP_SERVICE_NAME`
exits with status 2 and prints one line. The same happens for missing TLS
files or any other configuration error; no traceback is printed.

## Image contract

| Property | Value |
| --- | --- |
| Base | `python:3.13-alpine@sha256:2dafa4c9…a06e` (the CU-011 pin), used in both stages |
| Dependencies | The lock files of `circleup-grpc`, `circleup-db`, `circleup-events` and the service, installed `--require-hashes --only-binary=:all:` into `/opt/venv` |
| Contents of `/app` | `circleup`, `circleup_db`, `circleup_events`, `circleup_grpc` and the service's own package only, precompiled |
| User | `10001:10001` (non-root, no shell) |
| Port | `EXPOSE` the registry port only; `50053` is never used |
| Environment | `CIRCLEUP_SERVICE_NAME=<service>`, `CIRCLEUP_TLS_DIR=/run/secrets` |
| Health | `HEALTHCHECK python -m circleup_grpc.health_probe` over mTLS with the workload's own identity: every 10s, 10s timeout (3s RPC deadline), 30s start period |
| Stop | `STOPSIGNAL SIGTERM`. The service reports `NOT_SERVING`, drains for up to 10s, then exits 0 |

The root [.dockerignore](../.dockerignore) is an allowlist. Only the lock, the
platform sources and `services/*/src/` can enter the build context, so secrets,
`.env*`, virtualenvs and `.git` can never be copied into an image. Certificates
and keys are mounted when the container starts.

Build one image manually:

```powershell
docker build -f services/group-svc/Dockerfile -t circleup/group-svc:dev .
```

## Running with Compose

The eight services are in [compose.yaml](../infra/compose/compose.yaml) behind
the opt-in `services` profile. A plain `docker compose up` and the CU-008
verifiers are unchanged.

```powershell
node scripts/infra/bootstrap-secrets.mjs          # once: passwords and CU-011 PKI
docker compose -f infra/compose/compose.yaml --profile services up -d --build
docker compose -f infra/compose/compose.yaml --profile services ps   # all eight healthy
docker compose -f infra/compose/compose.yaml --profile services stop # graceful
```

Each service container:

- mounts only its own `tls.crt`/`tls.key` and the public CA, read-only, at
  `/run/secrets`;
- runs with a read-only root filesystem, all capabilities dropped,
  `no-new-privileges`, and pid and memory limits;
- joins `svc_net` and `data_net`, and mounts only its own CU-014 runtime
  database password at `/run/secrets/db_password`
  (see [service databases](service-databases.md));
- publishes no host ports;
- accepts domain RPCs only from the callers listed for it in `SERVICE_PEERS`
  ([registry.py](../packages/circleup-grpc/src/circleup_grpc/registry.py)), set
  through `CIRCLEUP_ALLOWED_PEERS`;
- has `stop_grace_period: 15s`, longer than the 10s drain.

On Linux, file-backed secrets keep the host file owner, as described for
CU-011. Set `CIRCLEUP_SERVICE_UID`/`CIRCLEUP_SERVICE_GID` to the owner of
`infra/compose/secrets/pki` so the 0600 keys stay readable without extra
capabilities. Docker Desktop on Windows and macOS works with the image's
default `10001`.

## Verification

```powershell
node scripts/platform/verify-service-images.mjs
```

The verifier runs the `services` profile under the isolated project
`circleup-svc-verify`. It never touches CU-008 containers, volumes or networks.
It checks:

1. **Compose model.** There are eight profile-gated services. Each mounts only
   its own TLS identity and app-role database password, joins `svc_net` and
   `data_net`, and publishes no ports.
2. **Images.** It builds all eight images and checks that each has user 10001,
   a single exposed registry port, the correct entrypoint, the health check and
   SIGTERM. It also checks that `/app` contains only the expected code and that
   no key, PEM, `.env` or passphrase files were baked in, apart from the
   system trust store.
3. **Containers.** It starts the eight containers and waits until all are
   healthy. It confirms each runs with a read-only root, dropped capabilities
   and read-only secret mounts, and that its logs contain no key material.
4. **Client checks.** An in-network client running as `api-gateway`
   ([check-services.py](../scripts/platform/check-services.py)) reaches every
   service by DNS name over mTLS. Each reports `SERVING`, a domain-path call
   reaches the server (`UNIMPLEMENTED` until CU-016), and plaintext is rejected.
5. **Wrong service.** The `group-svc` image started as `expense-svc` exits 2.
6. **Graceful stop.** SIGTERM to `group-svc` produces the graceful-shutdown
   log lines and exit code 0.
7. **Cleanup.** It removes the isolated containers and network in `finally`.
   The `circleup/<service>:dev` images are kept as build cache.

CI runs the same verifier on Ubuntu, in the `service-images-verify` job of
[ci-grpc-platform.yml](../.github/workflows/ci-grpc-platform.yml). Static
checks of the Dockerfiles, entrypoints, Compose and `.dockerignore` are in
[test_service_scaffold.py](../packages/circleup-grpc/tests/test_service_scaffold.py).
