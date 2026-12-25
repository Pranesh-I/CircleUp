# Status: docs/release-evidence

Documents for the review on 28 December 2026, from `release/v1.0.0` at `e862ea1`. Status values: OPEN, DONE, BLOCKED.

The task IDs were given without their names, which are only in the tracker. They were matched to the documents in the order they were
asked for. **To confirm:** CU-148 is the SBOM, CU-164 the threat model, CU-168 the requirement-to-test table with the decision records.

| Task | Status | What |
| --- | --- | --- |
| CU-148 | OPEN: draft written | [SBOM](../sbom/README.md) for the lock files and pinned images. Packages inside the built images are missing |
| CU-164 | OPEN: draft written | [Threat model](../threat-model/README.md) and [ADR-016](../adr/drafts/ADR-016-verified-user-between-services.md), a proposal for OPEN-21. The repository describes CU-164 as OPEN-21 itself, which is not built or independently checked |

## Checks, 25 December 2026, macOS, Node 24

- The SBOM is valid against the official CycloneDX 1.6 schema, and has no duplicate or dangling reference. `generate.mjs --check` passed.
- `npm audit` of the web and the admin lock file: 0 vulnerabilities.
