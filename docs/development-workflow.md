# CircleUp development workflow

CU-005 establishes repository governance for solo developer and release decision
owner Pranesh I (`@Pranesh-I`). Branch rules below are recommendations for manual
configuration; creating these files does not enable GitHub protection or deploy
anything. CI implementation belongs to CU-006.

## Authority and scope

Follow the approved [V1 business rules](requirements/business-rules-v1.md),
[MVP scope](requirements/mvp-v1.md),
[requirements baseline](requirements/baseline-v2.md) and
[ADR register](adr/README.md). Application V1 is distinct from architecture
revision v2. Preserve all eight functional requirements, web/mobile/admin scope,
eight domain-service boundaries and existing FR/NFR/T/ADR identifiers.

ADR-007 calls for protected main, short branches, independent review and GitHub
Actions. This task explicitly requests no mandatory independent approvals or
CODEOWNER reviews in GitHub. These settings accommodate solo integration but do
not demonstrate fulfillment of ADR-007's independent-review requirement.
OPEN-14's independent-review arrangement remains unresolved. Record a reviewer
arrangement or an explicitly approved architecture decision before claiming that
gate is satisfied; self-review and ownership alone cannot close it. This workflow
does not amend the approved ADR register or waive release acceptance.

## Branches and naming

| Branch | Purpose | Integration target |
| --- | --- | --- |
| `main` | Stable, explicitly approved production releases | Receives a release-promotion PR only |
| `release/v1.0.0` | Active V1 integration and staging candidate | `main` after release readiness and approval |
| `release/<major>.<minor>.<patch>` | Future release integration line, for example `release/v1.1.0` | `main` when approved |
| `feature/cu-<id>-<short-description>` | Short-lived feature work | Active release branch |
| `fix/cu-<id>-<short-description>` | Short-lived bug fixes, including urgent production fixes | Active release branch |
| `chore/cu-<id>-<short-description>` | Maintenance, documentation and repository governance | Active release branch |

Use lowercase kebab-case names. The task identifier `CU-005` is represented as
`cu-005` in `chore/cu-005-repo-governance`. Create task branches from the active
release branch and keep each branch focused on one task. Feature, fix and chore
PRs all target `release/v1.0.0` for this cycle, never directly `main`.

Start a new release line from stable `main` and record its version and scope.
For an urgent production patch while another release contains unfinished work,
create a patch release branch from `main`; integrate the fix there, validate and
promote that patch release, then carry the fix into the ongoing release through
a PR. Do not promote unrelated unfinished work or bypass release gates.

## Conventional commits and versions

Use `<type>(<optional-scope>): <description>`, with an imperative summary.
Types include `feat`, `fix`, `chore`, `docs`, `refactor`, `test`, `perf`, `build`
and `ci`. Include the task ID in the body or a `Refs: CU-005` footer.

Examples:

```text
chore(repo): add repository governance
feat(group): validate invitation acceptance
fix(expense): preserve exact settlement totals
```

Mark incompatible changes with `!` after the type/scope and explain them in a
`BREAKING CHANGE:` footer. Use conventional PR titles as well, since task PRs
are squash merged into the release branch.

Use semantic versions `MAJOR.MINOR.PATCH`: major for incompatible public-contract
changes, minor for compatible features and patch for compatible fixes. Record
contract and migration compatibility explicitly; pre-1.0 versions do not imply
stability. The first stable application release is `1.0.0`, on branch
`release/v1.0.0`, with final tag `v1.0.0`. Candidate tags such as `v1.0.0-rc.1`
identify staging builds and do not establish production approval. Do not move
published release tags; issue a new version for a correction.

## Pull request workflow

1. Branch from the active release line and implement the focused task. Link
   affected requirements, ADRs and open decisions rather than silently changing
   the baseline.
2. Open a PR into the active release branch using the
   [PR template](../.github/pull_request_template.md). Check the base explicitly;
   GitHub may default it to `main`. Record implementation, security, migration
   impact and reproducible verification evidence, including failures and checks
   not run.
3. Self-review the full diff, check for secrets and unrelated changes, and resolve
   review conversations. Record the tested commit, environment and results.
   Obtain independent review when available and identify its actual author;
   never label self-review as independent approval.
4. Merge the task PR into the release branch using squash merge with a
   conventional title. GitHub approval count is zero under the proposed solo
   settings. Keep evidence in the PR; CI checks are added by CU-006 later.
   Delete the merged task branch when no longer needed.
5. Validate the integrated release candidate in staging. Fix failures via new
   task PRs to the release branch and repeat affected verification for the
   resulting candidate SHA. A previous candidate's evidence is insufficient
   for changes that affect its results.
6. Open a release-promotion PR from `release/v1.0.0` to `main`, listing the
   included tasks, version, candidate SHA, staging evidence, remaining blockers,
   migration order and rollback plan. Record Pranesh's explicit production
   release approval and the independent-review gate's actual status. Do not
   promote a candidate with unresolved release gates.
7. Use a merge commit for release promotion to preserve ancestry between release
   and main. Identify the resulting main commit in release evidence, verify its
   tree matches the approved candidate, and associate immutable build artifacts
   with that identity. Create the final version tag on the approved main commit
   and deploy that version through a separately authorized production action.

Enable squash and merge commits in repository settings to support these two
merge paths. Do not require linear history, since promotion uses a merge commit.
GitHub's standard branch protection does not restrict PR source branches; Pranesh
must manually check that `main` receives only approved release promotions.

## Staging and production

Local Docker Compose comes first (ADR-008). The release branch is the staging
integration line; merging into it does not itself deploy or approve production.
Use local validation while remote staging is unavailable and report remote
coverage as NOT RUN. Remote staging should be secured and isolated from
production, with separate secrets and data. Remote Compose staging and the
ECS/managed AWS production target require explicit spend/provider approval under
OPEN-11/OPEN-14 before provisioning or chargeable operations. Local LiveKit is
the development baseline; managed pilot hosting remains conditional (ADR-005).

For each staging candidate record build/SHA, configuration, tested devices,
FR/NFR/T traceability, results and known limitations. Preserve private service
ports and gRPC/mTLS boundaries (ADR-001/002), per-service databases and migrations
(ADR-003), and Redis-to-worker-to-SQL/outbox sequencing (ADR-004). Maintain Group
rule authority (ADR-006); configuration updates to rules do not require a code
release. Never infer acceptance of these behaviors from governance files.

Production promotion requires the approved scope's acceptance evidence,
security/load reports, actual Android/iOS coverage, operational runbooks,
migration/recovery readiness and resolution of applicable open decisions.
First-release recovery objectives remain RPO 15 minutes, RTO 2 hours and seven
days of encrypted backups, with an isolated restore drill and deletion/expiry
replay before restored data is served (OPEN-12/OPEN-16). All T-01 through T-11
remain NOT RUN in the approved baseline; this task does not change their status.

Deploy the approved immutable artifacts with environment-specific configuration.
Record the deployed version, smoke checks and outcome. On failure, follow the
release's documented rollback procedure using the last known good artifacts;
database rollback or forward recovery must account for compatibility and data
loss, rather than assuming every migration is reversible. Fix the source through
the release PR path. The 28 December 2026 review is not an automatic deployment
date or permission to skip evidence. CI/deployment automation is outside CU-005.

## Recommended manual GitHub configuration

In **Settings > Branches**, create classic branch protection rules for the exact
pattern `main` and for `release/*`. The latter matches `release/v1.0.0`; keep
release names one segment after the slash. Check the repository plan supports
protection for its visibility before relying on enforcement. These steps are
recommendations only and have not been applied or verified remotely.

| Setting | `main` | `release/*` |
| --- | --- | --- |
| Require a pull request before merging | On | On |
| Require approvals | Off (zero mandatory approvals) | Off (zero mandatory approvals) |
| Require review from Code Owners | Off | Off |
| Require approval of the most recent reviewable push | Off | Off |
| Dismiss stale approvals | Off while approvals are optional | Off while approvals are optional |
| Require conversation resolution before merging | On | On |
| Require status checks to pass | Off until CU-006 supplies verified check names | Off until CU-006 supplies verified check names |
| Require branches to be up to date | Defer until required checks exist | Defer until required checks exist |
| Require deployments to succeed before merging | Off until deployment integration is available | Off until deployment integration is available |
| Require linear history | Off to allow release merge commits | Off |
| Do not allow bypassing the above settings (include administrators) | On | On |
| Allow specified actors to bypass required PRs | None | None |
| Allow force pushes | Off | Off |
| Allow deletions | Off | Off |

Leave push-actor restrictions unset for the solo repository; avoid enabling a
restriction that prevents Pranesh from merging. After CU-006 produces stable,
successful checks, manually select their exact, unique names for both rules and
require up-to-date branches. Do not configure placeholder checks that can never
report. Revisit approval requirements when an independent reviewer is available.

Enable squash merging and merge commits under **Settings > General**. Check
that no overlapping rule or ruleset weakens or unexpectedly blocks the intended
workflow. Verify the effective protection on both branches, a task PR's release
base, conversation enforcement, absence of direct-push/admin bypasses, and
blocked force pushes/deletions without destructive probes. Keep configuration
evidence with the governance task. Do not disable protection to make a release.

The [CODEOWNERS file](../.github/CODEOWNERS) assigns `@Pranesh-I` ownership of
every path, including governance files. Confirm the account has write access.
GitHub reads ownership from the PR's base branch, so ownership and the template
must reach each target branch through the normal integration/promotion path.
Ownership records responsibility; it does not create an independent reviewer.
GitHub does not let PR authors approve their own PRs, which is why mandatory
approvals and CODEOWNER review requirements remain disabled for this workflow.
No GitHub setting verifies the completeness of manual release evidence or
Pranesh's approval; those remain explicit release-promotion responsibilities.

GitHub references for the manual configuration:

- [Protected branches and available protection settings](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)
- [Creating branch protection rules and pattern matching](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/managing-a-branch-protection-rule)
- [CODEOWNERS syntax, permissions and base-branch behavior](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners)
