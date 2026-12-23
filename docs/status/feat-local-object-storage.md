# Status: feat/local-object-storage (before Wave 2, PR 2)

The storage prerequisite of Wave 2 Track C and disposable backends for tests, on `release/v1.0.0` at `a53a368`. Approved by
Pranesh on 23 December 2026. How it works, image check, limits and rollback: [local object storage](../local-object-storage.md).

Status values: OPEN, DONE, BLOCKED. DONE means every criterion was met and its tests ran and passed.

| Work (no tracker ID) | Status | Evidence |
| --- | --- | --- |
| Local S3-compatible storage in Compose | DONE | `verify-object-storage.mjs` |
| Check of Chainguard's MinIO image | DONE | [The images](../local-object-storage.md#the-images) |
| Private bucket, scoped account, TLS, signed links, negative tests | DONE | `verify-object-storage.mjs` |
| Disposable Redis and object storage in the test runner | DONE | `run.mjs --with redis,storage` |

This does not complete CU-077. Its client in `media-svc` and the settings of the real bucket are Wave 2.

## Test outcomes, 23 December 2026

| What | Result |
| --- | --- |
| `node scripts/infra/verify-object-storage.mjs` | Passed, 13 groups of checks. Two were added before the merge: no way around the proxy for expired upload links, and the configurable lifetime |
| `run.mjs --with redis,storage services/location-svc services/media-svc` | 15 of 15 passed. Without `--with`: 9 passed, 6 skipped |
| Signatures of both pinned images (cosign) | Valid |
| Vulnerability scan of both images (Trivy) | 0 findings |
| Full Python suite | 685 of 686 passed, 6 skipped (they need `--with`). The one failure guards that `compose.yaml` publishes no port. The test is unchanged: the browser's proxy moved to its own opt-in file. Its target was repeated: 151 of 151 passed |
| `verify-infrastructure.mjs --recreate`, own project | Passed |
| `test-pki.mjs`, lint, types, secret scan, dependency scan, smoke | Passed |
| `verify-service-images.mjs`, `verify-stack.mjs`, image scan | Only in CI: here they would replace the image tags of the running development stack |

**Found by the tests and fixed.** MinIO does not apply a policy's age limit to upload links. The rule was removed from
its policy, because it did nothing, and the proxy now sets the limit for
browsers. A program inside `storage_net` could still use an older upload link until the link's own expiry; only Media is there.

## Not done

- The development stack was not changed. Moving it needs its own approval.
- No AWS resource was created or changed, and the real bucket was not checked.
- The web app's Content-Security-Policy does not allow the storage address yet (Track C, with the first screen that needs it).
- Encryption of the volume, backups, load tests, access from a phone.
