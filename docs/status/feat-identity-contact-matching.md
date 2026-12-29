# Status: feat/identity-contact-matching (before Wave 2, PR 3)

The last prerequisites of Wave 2, on `release/v1.0.0` at `b2ae8fc`. Approved by Pranesh on 23 December 2026, including the
changes to the Identity protobuf, Compose, infrastructure scripts and shared tests.

Status values: OPEN, DONE, BLOCKED. DONE means every criterion was met and its tests ran and passed.

| Work (no tracker ID) | Status | Evidence |
| --- | --- | --- |
| A. Contact matching for CU-054 in Identity | DONE | `test_contact_references.py`, `test_access.py`; [design, key and risks](../identity.md#contact-references) |
| B. Migration generator | DONE | `test_new_revision.py`, all eight services; [review](../database-migrations.md#change-the-schema) |
| C. Bounded retries and safe logging for Cognito revocation | Code DONE; **defect WEB-2 stays OPEN** until a revocation is verified at the real Cognito | `revocation.test.ts`; [what stays at risk](../../apps/web/README.md#sign-out-and-cognito) |
| D. Lifetimes recorded: invitations 7 days, codes 10 minutes | DONE | Defaults of Identity and Group, tested; `identity.md`, `contract-coverage.md` |

CU-054 itself stays open: Group's side is Wave 2. How long to keep idempotency keys, events and jobs stays provisional, and nothing
is deleted automatically.

## Decision A: who has the key

The plan let Group keep the key, but then Identity could not calculate the hash. Now **only Identity has it**, and Group
stores references that it can compare but not make. This also exposes less: no address or key reaches Group's database.

## Test outcomes, 23 December 2026

| What | Result |
| --- | --- |
| Full Python suite | 707 of 709 passed, 6 skipped (they need `--with`). Both failures were naming and comment conventions of the contracts for the new methods. The methods now follow them, the tests are unchanged, and their groups passed when repeated |
| `services/identity-svc`: contact matching with real mTLS and PostgreSQL | 155 of 155 passed. Refused: other workloads, no, forged or unregistered user, suspended, deleted and unknown accounts. Unverified contacts never match |
| Migration generator, all eight services | 9 of 9 passed: exactly the one change that was made, and no file without a change |
| Web: contract, lint, 98 unit tests, build | Passed. 8 new tests: 503, 429, lost connection, refusal, all attempts used, nothing secret in the log, sign-out does not wait |
| Web: browser tests on this computer | **27 of 31.** Page loads and clicks timed out, as in the [Gate's unexplained local failures](feat-mvp-gate.md). A repeat of the four: 2 passed. All 31 passed in CI on `3e20d40` |
| `bootstrap-secrets.mjs` on existing secrets | 0 files changed, 1 added |
| Lint, types, contract compatibility, secret scan, dependency scan | Passed |
| `verify-service-images.mjs`, `verify-stack.mjs`, image scan | Only in CI: here they would replace the image tags of the running development stack |

## Not done

- The development stack was not changed. Before `identity-svc` is updated there, `bootstrap-secrets.mjs` must add the new key.
- **WEB-2 is not resolved.** Its cause is not known, and revocation was tested against the fake provider only. To close it, sign out
  through the real Cognito and show that the old refresh token is refused there.
- **The local browser failures are not resolved.** Failed here on 23 December 2026: `groups.spec.ts` (creates a group and an
  invitation link) and three in `invitations.spec.ts` (registers and joins, declines a link, `CONTACT_NOT_VERIFIED`). In the
  repeat the first two failed again. About 1.9 GB of memory was free. That is a possible cause, not a confirmed one.
- Nothing limits how many addressed invitations a person creates. That is Group's part of CU-054 and one of its
  [acceptance criteria](wave-2-prompts.md).

## Rollback

Revert the merge commit. There is no migration and no stored data. The unused key file may stay. After Group has started to store
references (CU-054), keep the key: without it open addressed invitations match nobody.

## Merged and verified, 23 December 2026

**Final release commit before Wave 2: `583778c6fd338896515591c5f9191fb644ea5906`** on `release/v1.0.0`.

| PR | Merge commit | Prerequisite | Release CI on the merge commit |
| --- | --- | --- | --- |
| #14 | `a53a368` | PostgreSQL TLS, Redis TLS and users (CU-053) | Included in the runs below |
| #15 | `b2ae8fc` | Object storage, disposable test backends | 14 of 14 checks passed |
| #16 | `583778c` | Contact matching, migration generator, revocation retries | 14 of 14 checks passed |

Merged does not mean resolved: WEB-1, WEB-2 and the local browser failures above stay open. The development stack still ran
`b7c20e0` when this was written; its upgrade has its own [runbook](../runbooks/upgrade-before-wave-2.md).
