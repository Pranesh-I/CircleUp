# Status: docs/release-evidence

Documents for the review on 28 December 2026, from `release/v1.0.0` at `e862ea1`. Status values: OPEN, DONE, BLOCKED.

The task IDs were given without their names, which are only in the tracker. They were matched to the documents in the order they were
asked for. **To confirm:** CU-148 is the SBOM, CU-164 the threat model, CU-168 the requirement-to-test table with the decision records.

| Task | Status | What |
| --- | --- | --- |
| CU-148 | OPEN: draft written | [SBOM](../sbom/README.md) for the lock files and pinned images. Packages inside the built images are missing |
| CU-164 | OPEN: draft written | [Threat model](../threat-model/README.md) and [ADR-016](../adr/drafts/ADR-016-verified-user-between-services.md), a proposal for OPEN-21. The repository describes CU-164 as OPEN-21 itself, which is not built or independently checked |
| CU-168 | OPEN: draft written | [Requirement-to-test table](../requirements/requirement-tests.md) and [ADR-017 to ADR-025](../adr/drafts/ADR-017-to-025-decisions-since-wave-1.md) |

They stay OPEN until Pranesh has read them, and because much of what they describe is NOT RUN.

## For Pranesh

1. Are the three task IDs matched correctly?
2. ADR-016 (OPEN-21): is option C approved, to be built after the review?
3. ADR-017 to ADR-024: confirm. ADR-022 needs the choice of OpenFreeMap, and ADR-024 has no recorded approver. ADR-025 is a proposal.
4. Account deletion, a request limit at the gateway, renewal of certificates and HSTS have no task.
5. CI does not check npm packages for known vulnerabilities. Changing that touches the shared workflow.

## Choices to know about

- Only new files. The decision register, the README and the shared files are unchanged, so nothing links to these documents yet.
- The admin portal is not in the release, so it is not in the SBOM. After merging pull request #37 run `node docs/sbom/generate.mjs` again.
- PASS in the table means a CI result on `e862ea1`, or an earlier recorded run that is named as such. Nothing was taken over as passed for this commit without a CI run on it.
- The threat model numbers its threats TM-01 onwards, so that they are not confused with the acceptance tests T-01 to T-11.

## Checks, 25 December 2026, macOS, Node 24

- The SBOM is valid against the official CycloneDX 1.6 schema, and has no duplicate or dangling reference. `generate.mjs --check` passed.
- `npm audit` of the web and the admin lock file: 0 vulnerabilities.
- The CI results of `e862ea1` were read from GitHub: 16 of 16 green, two of them without content (admin, mobile).
- Links, headings and test names in the new documents were checked by a script.
- `gitleaks` 8.30.1, the version of CI, over the commits of this branch: no secret found.
- NOT RUN here: the Python tests, lint and image scans, because this computer has no Docker. No application code changed; CI runs them on the pull request.
