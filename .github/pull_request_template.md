## Task and description

- Task ID: CU-___
- Description and purpose:
- Related requirements / ADRs / issue links:
- Base branch: `release/v1.0.0` for task integration; `main` for approved release promotion.

## Implementation changes

- Changes made:
- Affected apps, services, contracts or documentation:
- Compatibility, rollout and rollback notes:

## Testing and verification evidence

Record commands or manual steps, expected and actual outcomes, environment,
tested commit SHA, date and evidence links. Mark each result PASS, FAIL or
NOT RUN; explain failures and checks that were not run. Use N/A with a reason
where a check does not apply. Do not include secrets or personal data.

| Check / requirement or test ID | Command or steps | Expected / actual result | Status | Evidence |
| --- | --- | --- | --- | --- |
| | | | | |

## Security considerations

- Authentication, scoped authorization and privacy impact:
- Secrets, dependencies, logging and exposed interfaces:
- Risks, mitigations and security verification (or N/A with reason):

## Database migration impact

- Migration required: Yes / No (explain).
- Owning service/database and migration identifiers:
- Compatibility, backfill, retention/deletion and restore impact:
- Migration verification, rollout order and recovery/rollback plan:

Each service owns its migrations; preserve database/role isolation and avoid
cross-service SQL or distributed database transactions. Use N/A with a reason
for fields without impact.

## Completion checklist

- [ ] Task scope and implementation changes are described; the base branch is correct.
- [ ] Changes match the approved V1 requirements and ADRs; deviations and open decisions are explicit.
- [ ] Relevant verification evidence is recorded, including FAIL / NOT RUN / N/A reasons.
- [ ] Security and privacy implications are assessed; no secrets or personal data are included.
- [ ] Database migration impact and recovery are documented, or N/A is justified.
- [ ] Documentation, contracts and rollback instructions are updated where affected.
- [ ] The complete diff has been self-reviewed and review conversations are resolved.
- [ ] Review evidence identifies self-review versus independent review and any outstanding gate.
- [ ] For release promotion: staging evidence, release version, Pranesh's explicit approval and production/rollback readiness are recorded; otherwise N/A is explained.

Self-review by the author is not independent approval. See the
[development workflow](../docs/development-workflow.md) for the solo-review
limitation, release gates and recommended GitHub rules.
