# Wave 3 integration

Branch `test/wave-3-joint`, from `release/v1.0.0` at 29182f0 (PRs #22 to #29). Coordination work without a tracker ID.

| Work | Status | Evidence |
| --- | --- | --- |
| Group, Location, Media, Expense, Event, Notification and Call together | DONE | `tests/e2e/wave3`, 7 tests; see its README for what it covers |
| Documentation corrections postponed from Wave 3 | DONE | Status files of Event, Notification and Call; decided values in `contract-coverage.md` |
| Upgrade guide for the development stack | DONE, not executed | [upgrade-wave-3.md](../runbooks/upgrade-wave-3.md). Needs Pranesh's approval |

Test runs on 25 December 2026: `tests/e2e/wave3` 7 passed, `tests/e2e/wave2` 8 passed (its helpers gained a few lines). No service code
changed, so the other suites ran in CI only. The joint test found no defect in the services.

Time until people were out, in two runs with all services in one process. The limit is 5 seconds.

| Case | Seconds |
| --- | --- |
| Removed member: call, map, others told | 0.71 to 1.56, 0.79 to 0.82, 0.55 to 1.30 |
| Suspended group: call | 0.63 to 0.72 |
| Calls switched off: call | 0.99 to 1.08 |
| Accounts cannot be checked: call | 2.49 to 2.90 |

## Open, each needs a task or a decision

- **Event after its start.** Event's status file said that the time is fixed. Its code keeps only the start time, start action and
  reminders fixed. The file now says what the code does, because a later end is useful. The web app does not offer it yet.
- **Account deletion.** Expense, Event, Notification and Call, like Location and Media, do not yet erase the data of a deleted account.
- **Compose** does not set `pull_policy` for the services' own images. A start without a build asks Docker Hub for `circleup/...`.
- **`scripts/test/run.mjs`** reads the repository through the Windows mount, which makes Media's tests slow and sometimes fail. The
  runner of this test copies the sources first. The shared one could do the same.
- **Real calls** were tested without a browser or a phone. Plan that with CU-117.
- **Certificates** of the development stack expire on 21 January 2027.
