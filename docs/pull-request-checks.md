# Pull request checks (CU-147)

[ci-pull-request.yml](../.github/workflows/ci-pull-request.yml) runs on every pull
request into `release/*` or `main`, and after each merge.

| Check | Run it locally |
| --- | --- |
| `lint`: Python, shell and workflow lint | `node scripts/ci/check.mjs lint` |
| `types`: mypy | `node scripts/ci/check.mjs types` |
| `contracts`: generated files, protobuf lint, breaking changes | `node scripts/ci/check.mjs contracts` |
| `secrets`: gitleaks over the Git history | `node scripts/ci/check.mjs secrets` |
| `deps`: known vulnerabilities in the lock files | `node scripts/ci/check.mjs deps` |
| `unit-tests`: every Python target, on 3.12 and 3.13 | `node scripts/test/run.mjs` |
| `database-provisioning` in [ci-database.yml](../.github/workflows/ci-database.yml): PostgreSQL, Redis and object storage | `verify-private-data.mjs` and `verify-object-storage.mjs` in `scripts/infra`; `node scripts/test/run.mjs --with redis,storage services/location-svc services/media-svc` |
| `compose-build-and-scan`: build, migrate, run, scan images | `node scripts/platform/verify-stack.mjs`, then `node scripts/ci/check.mjs images` |
| `web-verify`: contract, lint, unit tests, build and browser tests of the member web app | In `apps/web`: `npm ci`, `npx playwright install chromium`, then `npm run verify` |
| `admin-verify`: the same for the administration app | In `apps/admin`, the same commands |
| `mobile-verify`: contract, lint, types and unit tests of the mobile app | In `apps/mobile`: `npm ci`, then `npm run verify`. The Android build runs on a developer computer, not in CI |

`node scripts/ci/check.mjs` without arguments runs all its checks in parallel. The
local commands need Docker and Node.js only. `web-verify` runs against fakes and needs no Docker.

`pr-checks` succeeds only if every job above succeeded. Add it as a required status
check for `release/*` and `main` next to `repository-smoke-checks`; until then these
checks report but do not block a merge.

## When a scan fails

- **Dependency:** any known vulnerability fails. Run
  `node scripts/deps/lock.mjs --upgrade`, or upgrade the one package.
- **Image:** HIGH and CRITICAL findings that have a fix fail. Update the base image
  digest in every Dockerfile. If upstream has not rebuilt yet, raise the minimum
  package versions in the `apk add` line instead. For object storage, see
  [updating the images](local-object-storage.md#update-an-image).
- **Secret:** revoke the credential first; removing the commit is not enough. For a
  false positive, add its exact fingerprint to `.gitleaksignore` with a reason.
- **Breaking contract:** see [API contracts](api-contracts.md#compatibility).

New vulnerabilities can appear without a code change, so an unchanged branch can
start failing.
