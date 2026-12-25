# Software bill of materials (CU-148)

Status: **DRAFT**, 25 December 2026, for release commit `e862ea1`. The list is complete for what the lock files and Dockerfiles name.
It is not a list of everything inside the built images; see [what is missing](#what-is-missing).

[circleup.cdx.json](circleup.cdx.json) lists the parts CircleUp is made of, in the CycloneDX 1.6 format that vulnerability scanners read.

```sh
node docs/sbom/generate.mjs           # write it again, after any change to a lock file or image
node docs/sbom/generate.mjs --check   # does it still match?
```

The script reads only files in this repository. It needs Node.js, no packages and no network. CI does not run it.

## What is in it

733 parts: 180 are shipped or run with CircleUp (`"scope": "required"`), 553 are used only to build and test (`"excluded"`).

| Unit | Parts | From |
| --- | --- | --- |
| Eight domain services | 31 to 40 each, mostly the same | `packages/circleup-{grpc,db,events}` and the service's own `requirements.lock.txt`, `Dockerfile` |
| `api-gateway` | 29 | `packages/circleup-grpc`, `gateway` |
| `web`, the member app | 112 | `apps/web/package-lock.json`, the bundled font |
| `livekit` | 3 | `infra/livekit/Dockerfile`: the source commit, one replaced Go module, the base image |
| `infrastructure` | 5 | PostgreSQL, Redis, RabbitMQ, MinIO and HAProxy, by digest, from `infra/compose` |
| Tools and tests | 553 | Developer lock files, npm development packages, CI tool images, GitHub Actions |

Different packages: 59 from PyPI and 111 from npm are shipped. No Python package is shipped in two versions.

Python packages are installed with their hashes checked, and npm packages with `npm ci`. The npm hashes are in the list. Those for Python are not, because
a version has one for each file; they are in the lock files.

## Known vulnerabilities

| Check | Result |
| --- | --- |
| Python lock files, `pip-audit`, in CI on `e862ea1` | PASS, with one approved exception, below |
| `npm audit` of `apps/web`, 25 December 2026, 15:08 UTC | PASS: 0 found |
| `npm audit` of `apps/admin` on `feat/admin` (`f9bc3a5`), the same time | PASS: 0 found |
| Built images, Trivy, HIGH and CRITICAL with a fix | Part of the CI job `compose-build-and-scan`; for its result see the [test table](../requirements/requirement-tests.md#ci-on-the-release-commit) |
| `scripts/providers/requirements.lock.txt` | NOT RUN: `scripts/ci/check.mjs` leaves this file out |
| Scan of this SBOM file | NOT RUN |

**Exception:** Pillow 13.0.0 in `media-svc`, CVE-2026-137940. The fault is in `ImageMath`, which Media never loads;
`services/media-svc/tests/test_images.py` guards that. No release had a fix on 24 December 2026. Remove the exception when there is one.

## Findings

| # | Finding | Proposal |
| --- | --- | --- |
| 1 | **CI does not check npm packages for known vulnerabilities.** It installs them with `--no-audit`, and the `deps` check reads Python files only | Add `npm audit` to the web, admin and mobile jobs. The workflow is a shared file, so this needs approval |
| 2 | **LGPL-3.0-or-later** in the web app: `sharp` brings the image library `libvips` for Next.js. The other licences declared by shipped npm packages are MIT, ISC, BSD, 0BSD and Apache-2.0, and CC-BY-4.0 for the data of `caniuse-lite` | Before CircleUp is distributed, decide whether `sharp` is needed at all, and add the licence texts and notices |
| 3 | `tests/e2e/mvp/Dockerfile` uses `node:22.18.0-bookworm-slim` without a digest, the only image that is not pinned. It is for tests only | Pin it |
| 4 | The security updates in the Dockerfiles (`apk add 'busybox>=…'`) set a minimum, not an exact version. Two builds can differ | Accept, or record the packages of each released image |

## What is missing

- **Packages inside the images** (Alpine, Wolfi, the Python runtime) and **LiveKit's Go modules**. They need the built images. This computer has no
  Docker, so NOT RUN here. For a release, make one list per image, for example with the pinned Trivy:
  `trivy image --format cyclonedx --output <service>.cdx.json circleup/<service>:dev`
- **`apps/admin`** (pull request #37) and **the mobile app** are not on this commit. The script picks up `apps/admin` and `apps/mobile` once they
  have a `package-lock.json`. Run it again after the merge. Libraries that the native Android build adds are not in that file.
- **Licences of Python packages.** Lock files do not contain them. Those of npm packages are as the authors declared them; nobody has reviewed them.
- **Which package needs which.** The list says which unit contains a package, not why.
- npm lists the variants for every operating system, such as `sharp` for Windows. Only one of them is installed.
- Services that are not packages: Cognito, the map server OpenFreeMap, and email, SMS and push providers, which are not chosen yet.
- The list is not signed, and the images have no signed record of how they were built.
