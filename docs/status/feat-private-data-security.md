# Status: feat/private-data-security (before Wave 2, PR 1)

CU-053 and the Redis and worker prerequisites of Wave 2 Track B, on `release/v1.0.0` at `0287cbe`. Approved by Pranesh on
23 December 2026, including the changes to Compose, `packages/circleup-db`, infrastructure scripts and CI.
How it works, limits, upgrade and rollback: [private data security](../private-data-security.md).

Status values: OPEN, DONE, BLOCKED. DONE means every criterion was met and its tests ran and passed.

| Task | Status | Evidence |
| --- | --- | --- |
| CU-053 | DONE | Test outcomes below |
| Redis settings and `location-worker` in Compose (no tracker ID) | DONE | Both workloads checked against real servers. The worker's program is CU-070, not part of this |

## Acceptance criteria

The tracker has only the name: "Implement private data TLS/ACLs, service-scoped secrets, retries, timeouts and negative
access tests". Derived from it, the architecture (page 13) and the approval:

| # | Criterion | Checked by |
| --- | --- | --- |
| 1 | PostgreSQL and Redis accept only TLS from the network; clients check CA and server name | `verify-private-data.mjs`, `verify-databases.mjs` |
| 2 | Each workload has its own account and reaches only its own data | The same two |
| 3 | Containers mount only their own secrets; none in logs or container settings | `verify-service-images.mjs`, `verify-private-data.mjs` |
| 4 | Timeouts and limited retries on every connection | `test_redis_client.py`; the others existed |
| 5 | Refused: plaintext, wrong CA, wrong host, no or wrong password, foreign users, databases, keys, channels and administrative commands | `verify-private-data.mjs`, `verify-databases.mjs` |
| 6 | Redis memory is limited and an accepted sample is not lost silently | `verify-private-data.mjs`: full memory, killed server |
| 7 | New certificates never change existing ones | `test-pki.mjs`; also compared for this checkout: 0 existing files changed, 7 added |
| 8 | Existing volumes keep their data, forwards and back | `verify-private-data.mjs`, synthetic data |

## Test outcomes, 23 December 2026

| What | Result |
| --- | --- |
| `node scripts/infra/verify-private-data.mjs` | 13 of 13 passed, 139 seconds |
| `node scripts/infra/verify-databases.mjs`, own project | Passed: 16 roles, 8 databases |
| `node scripts/infra/verify-infrastructure.mjs --recreate`, own project | Passed, and again on the final configuration before the merge |
| `node scripts/infra/test-pki.mjs` | 5 of 5 passed |
| Full Python suite | 682 of 683 passed. The one failure expected migration jobs to mount no CA certificate, which they now need. The test still demands an exact list, now with the CA. Its target was repeated with two new tests: 150 of 150 passed |
| MVP journey with every database connection over TLS | 17 of 17 passed, 561 seconds |
| Dead letters on the real broker | 5 of 5 passed |
| Lint, types, secret scan, smoke | Passed |
| `verify-service-images.mjs`, `verify-stack.mjs`, image scan | Only in CI: here they would replace the image tags of the running development stack |

## Completion

| What | Result |
| --- | --- |
| Pull request | [#14](https://github.com/Pranesh-I/CircleUp/pull/14), final commit `662482f`, 14 of 14 CI checks passed |
| Merge | Approved by Pranesh, merged into `release/v1.0.0` on 23 December 2026 as `a53a368` |
| CI on `release/v1.0.0` after the merge | All 5 workflows, 14 of 14 jobs passed. They include the checks that could not run here |

**Found by the tests and fixed.** With its defaults, Redis copied trimmed stream entries into its rewritten file. With
`stream-node-max-entries 1` the current files no longer contain them after a rewrite. This is
[not secure erasure](../private-data-security.md#location-data-in-redis).

## Changed behaviour

- The PostgreSQL administrator can no longer sign in over the network, only from inside the container.
- Redis flushes every write to disk before it answers. This is slower than before; it was not load tested.
- `verify-infrastructure.mjs` accepts `--project`, so that it can run away from the development stack.

## Not done

- The development stack was not changed. Moving it needs its own approval; the steps are in the document above.
- How Location trims, rewrites and expires its data is described, but its code is Wave 2 (CU-069 to CU-074).
- `location-worker` needs one approved Compose change in CU-070: its profile.
- Certificate renewal, password rotation, encryption of volumes, load tests, Redis replicas and backups.
- An upgrade test with development data: only synthetic volumes were used.
