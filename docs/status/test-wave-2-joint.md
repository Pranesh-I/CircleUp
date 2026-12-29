# Wave 2 integration

Branch `test/wave-2-joint`, from `release/v1.0.0` at d6869ac (PRs #18 to #21). Coordination work without a tracker ID.

| Work | Status | Evidence |
| --- | --- | --- |
| Group, Location and Media together | DONE | `tests/e2e/wave2`, 8 tests; see its README for what it covers |
| Documentation corrections postponed from Wave 2 | DONE | Restart policy of the web app in both runbooks; `location-worker` starts with the services |
| Upgrade guide for the development stack | DONE, not executed | [upgrade-wave-2.md](../runbooks/upgrade-wave-2.md). Needs Pranesh's approval |

## Open, each needs a task or a decision

- **Speed of permission checks.** With 1,000 people sharing at once, Group sometimes answered too late and sharing ended. The services use
  the slow pure Python version of protobuf, because the images are built on Alpine. Left for CU-162, after the review of
  28 December 2026. First choice: build protobuf's compiled version for Alpine; else change the base image. More
  instances are needed for 5,000 users anyway. The base image stays Alpine until then, approved on 25 December 2026
  ([ADR-024](../adr/README.md#decisions-added-on-25-december-2026)).
- **Account deletion.** Location and Media do not yet erase the data of a deleted account, and no service reports that it did. Location also
  does not read `rules_changed`; its regular checks apply new rules within five seconds without it.
- **Pillow.** Remove the exception for CVE-2026-137940 in `scripts/ci/check.mjs` when a fixed version is out.
- **Seen once:** in one of several runs, checking a small photo took more than ten seconds on the overloaded computer, and Media answered
  "try again". It did not happen again. Watch it in the real stack.
- The web app has no pages for location and photos.
