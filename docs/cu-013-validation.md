# CU-013 validation record

Task: *Scaffold Dockerfiles and service entrypoints for all eight domain
services* (Platform, owner Pranesh). See the
[domain service image guide](domain-service-images.md).

## Delivered

- **Images:** `services/<service>/Dockerfile` for all eight services. Each
  build uses two stages on the pinned CU-011 base image and installs
  hash-locked wheels only. The image runs as non-root 10001, exposes the
  registry port, has an mTLS health check and stops on SIGTERM.
- **Entrypoints:** `python -m <service_pkg>` calls the CU-012 `run()`, pinned
  to its own service. CU-016 will add the contracts to `REGISTRARS` and
  `SERVICE_NAMES`.
- **Platform change:** `run(expected_service=...)` was added. Configuration
  errors now exit with status 2 and print one line, with no traceback.
- **Build context:** the root `.dockerignore` is an allowlist.
- **Compose:** the eight services sit behind the opt-in `services` profile.
  Each has its own secrets, `svc_net` only, no host ports, a read-only root,
  dropped capabilities, resource limits and a 15s stop grace. The default
  profile is unchanged (postgres, rabbitmq, redis).
- **Verification:** `scripts/platform/verify-service-images.mjs` and the
  in-network client `check-services.py`, which also run as the CI job
  `service-images-verify`.
- **Static checks:** `test_service_scaffold.py`, part of the CU-012 test suite.

## Verification (local, 22 December 2026, Docker 29.6.2)

```powershell
node scripts/platform/verify-service-images.mjs   # all PASS, exit 0
node scripts/platform/test-grpc-platform.mjs -q   # 73 passed (CU-012 + CU-013 static checks)
docker compose -f infra/compose/compose.yaml config --services   # default: postgres, rabbitmq, redis
```

These runs showed:

- All eight images build, using this checkout's real CU-011 workload
  certificates.
- All eight containers become healthy through their own-identity mTLS probe.
- The `api-gateway` client reaches every service by DNS name over mTLS.
- Plaintext is rejected by all eight services.
- An image started under the wrong service name exits 2.
- SIGTERM shuts a service down gracefully with exit 0.
- The isolated project is removed afterwards.

The first verifier run flagged Alpine's public CA bundle
(`/etc/ssl1.1/cert.pem`) as possible key material. That path holds the system
trust store, so it is excluded from the scan in the same way as `/etc/ssl/`.

## Not claimed

- Remote CI success, until the workflow has run on GitHub.
- Domain RPCs or contracts (CU-016).
- Database attachment or roles (CU-014/CU-015).
- The gateway (CU-018).
- Per-service peer allowlists beyond `api-gateway`.
- Image signing, vulnerability scanning or registry publication.
- Production deployment or T-10 acceptance.
