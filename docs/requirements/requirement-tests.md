# Requirements and their tests (CU-168)

Status: **DRAFT**, 25 December 2026, for release commit `b9066f5`. Which test shows which [requirement](baseline-v2.md), and what has not been tested.

## In short

- **All eleven acceptance tests, T-01 to T-11, are NOT RUN.** Parts of several were tried in other ways; none was run as described.
- **The automated tests pass, with one exception.** On `b9066f5` the check of the member web app, `web-verify`, **FAILED**. It passed on `e862ea1`, and
  `apps/web` is the same in both. The cause is [a race in one test](#the-failed-web-verify), not a fault of the app.
- The tests show that the parts follow their rules. They use fakes for what lies outside a part, so **they do not replace acceptance**.
- **None of the performance targets has been measured** under the approved conditions.
- **Nothing was tested on a phone, on AWS, or by somebody independent.**

**PASS** and **FAIL** are results of a test that ran. **NOT RUN** means that there is no result, also if parts of it work.

## Acceptance tests

The baseline names these tests and what they cover. Their full scenarios are on page 37 of the architecture PDF, which is not in the repository.

| Test | Covers | Result | Closest evidence so far | Missing |
| --- | --- | --- | --- | --- |
| T-01 | Sign-in, profile, age, organizations | **NOT RUN** | Two real accounts through Cognito on the web, 23 December (CU-050) | Mobile; organizations with real services |
| T-02 | Groups and invitations, p95 under 2 s | **NOT RUN** | MVP journey, 17 of 17, 23 December (CU-047, CU-048) | Email and SMS: no provider. Leaving and transfer with everything real. Measurement |
| T-03 | Location: stop, replay, recovery | **NOT RUN** | `services/location-svc/tests`: also with the worker killed | The whole path with a real browser and phone |
| T-04 | Live location, p95 under 3 s | **NOT RUN** | None | Measurement from sender to map |
| T-05 | Photos, p95 under 5 s | **NOT RUN** | Media with real storage in its tests | The web app with the real Media. Measurement. 4G |
| T-06 | Exact finances | **NOT RUN** | `services/expense-svc/tests`, also with random changes | The web app with the real Expense |
| T-07 | Call of eight people, connected under 5 s | **NOT RUN** | Sound through a real LiveKit, 24 and 25 December (CU-100). Two people with sound and video in one browser | Eight people, two computers, a phone, TURN from outside, measurement |
| T-08 | Events, answers, reminders, call or notify | **NOT RUN** | `tests/e2e/wave3`, 7 of 7, 25 December | Delivery by push: no provider. The web app with the real Event |
| T-09 | Rule changes and administration | **NOT RUN** | Group's tests; the admin portal with fakes | The admin portal with real services (CU-140) |
| T-10 | Architecture: containers, ports, mTLS, CI | **NOT RUN** | CI checks 6 to 11 [below](#ci-on-the-release-commit) cover much of it | One run of the whole test with a record |
| T-11 | 5,000 users, 500 calls, security, restore | **NOT RUN** | None | Load test (CU-162), penetration test, restore drill, dashboards. The load test may cost money and needs approval |

## Functional requirements

"Automated" are tests in CI on `b9066f5`. For the member web app they are those on `e862ea1`, see [above](#in-short). The service tests use real PostgreSQL and mTLS, and mostly fakes of the neighbouring services. The web tests
use a real browser and a fake gateway that checks every message against the API contract. File names are in the `tests` folder of the
service, of `apps/web` or of `apps/admin`.

| Requirement | Services: automated | Web app: automated | Acceptance |
| --- | --- | --- | --- |
| **FR-01** Accounts, age, organizations, roles | PASS: Identity `test_tokens`, `test_accounts`, `test_organizations`, `test_access`, `test_rules` | PASS: `sign-in`, `onboarding`, `session` | T-01 NOT RUN |
| FR-01 Delete account | In the release since 26 December (#61). Tried twice with all eight services on a separate stack (`tests/e2e/deletion`), with stand-ins for sign-in and without photos. With the real services: **NOT RUN** | None | T-01 NOT RUN |
| FR-01 Same account on mobile | **NOT RUN**: the mobile app is not in the release | | T-01 NOT RUN |
| **FR-02** Create, invite, join, remove, transfer, leave | PASS: Group `test_create`, `test_invitations`, `test_addressed_invitations`, `test_manage_invitations`, `test_leaving`, `test_ownership`, `test_membership_races` | PASS: `groups`, `invitations`, `members` | T-02 NOT RUN |
| FR-02 Edit name and description | **NOT RUN**: `UpdateGroup` is not built | None | T-02 NOT RUN |
| FR-02 Invitation arrives by email or SMS | **NOT RUN**: no provider (CU-093 blocked) | | T-02 NOT RUN |
| **FR-03** Live location and pins, stop at any time | PASS: Location `test_sharing`, `test_consent`, `test_ingest`, `test_worker`, `test_durability`, `test_live`, `test_pins`, `test_revocation`; gateway `test_location_stream` | PASS: `live-location`, `location` | T-03, T-04 NOT RUN |
| **FR-04** Album, upload, download, thumbnails, limits | PASS: Media `test_uploads`, `test_album`, `test_quota`, `test_images`, `test_cleaner`, `test_work` | PASS: `photos`, `upload` | T-05 NOT RUN |
| **FR-05** Splits, balances, simplified debts, settlements | PASS: Expense `test_money`, `test_expenses`, `test_ledger`, `test_settlements` | PASS: `expenses` | T-06 NOT RUN |
| **FR-06** Audio and video calls, ringing, mute, eight people | PASS: Call `test_calls`, `test_ringing`, `test_lifecycle`, `test_races`, `test_revocation`, `test_webhooks`, all with a fake LiveKit | PASS: `calls`, with a fake LiveKit | T-07 NOT RUN |
| **FR-07** Events, answers, reminders, call or notify | PASS: Event `test_events`, `test_rsvp`, `test_reminders`, `test_changes` | PASS: `events` | T-08 NOT RUN |
| FR-07 Reminder reaches a phone | **NOT RUN**: no push provider (CU-094 blocked) | | T-08 NOT RUN |
| **FR-08** Rules, users, groups, reports | PASS: Group `test_rule_publishing`, `test_rule_scopes`, `test_effective_rules`, `test_admin_rules`, `test_reports`, `test_moderation`; Identity `test_suspension` | PASS, admin portal: `rules`, `history`, `accounts`, `organizations`, `reports` | T-09 NOT RUN |

## Non-functional requirements

| Requirement | Automated | Measured under the approved conditions | Acceptance |
| --- | --- | --- | --- |
| **NFR-01** Join p95 under 2 s | None | **NOT RUN** | T-02 NOT RUN |
| NFR-01 Live location p95 under 3 s | None | **NOT RUN** | T-04 NOT RUN |
| **NFR-02** Call connected p95 under 5 s, eight people stable | None. A layout for eight people is tested, not their sound | **NOT RUN** | T-07 NOT RUN |
| **NFR-03** 10 MB photo shared p95 under 5 s, also on 4G | None | **NOT RUN** | T-05 NOT RUN |
| NFR-03 Exact money | PASS: Expense `test_money`, `test_ledger` | Not a matter of load | T-06 NOT RUN |
| **NFR-04** Age and size checked on the server | PASS: Group `test_authorize`, `test_membership_races`; Identity `test_accounts` | Not a matter of load | T-09 NOT RUN |
| NFR-04 5,000 users and 500 calls | None. Known to be **insufficient today** for 1,000 sharers, see below | **NOT RUN** | T-11 NOT RUN |
| **NFR-05** Deployed apps | Nothing is deployed | **NOT RUN** | T-11 NOT RUN |
| NFR-05 Traceability | This table, a draft | | |
| NFR-05 Security report | [Threat model](../threat-model/README.md), [SBOM](../sbom/README.md), drafts | Penetration test **NOT RUN** | T-11 NOT RUN |
| NFR-05 Dashboards and alerts | None (CU-153) | **NOT RUN** | T-11 NOT RUN |
| NFR-05 Runbooks | For the local stack only, in [docs/runbooks](../runbooks) | | |
| NFR-05 Restore drill | None | **NOT RUN** | T-11 NOT RUN |

**Known limit.** On 24 December 2026 Location's check of 1,000 people sharing at once took between 0.85 and 1.39 seconds, with a limit of 1 second. In one of three
runs most of the sharing ended. All services shared one process on a busy computer, so this is a warning, not a measurement
([details](../../tests/e2e/wave2/README.md#how-many-people-can-share-at-once)).

## Rules that cut across

| Rule | Automated, in CI | With several real services |
| --- | --- | --- |
| Access ends within 5 seconds (OPEN-06, OPEN-17) | PASS: Location and Call `test_revocation`, gateway `test_location_stream`, `test_notification_stream` | PASS on 25 December: slowest 2.90 s in `tests/e2e/wave3`. Identity and LiveKit were fakes |
| Photo link ends after 60 seconds (OPEN-06) | PASS: Media `test_album`, `test_storage` | PASS with the real Group: `test_with_group` |
| Coordinates gone within 1 hour (OPEN-08) | PASS for the database and Redis: `test_worker`, `test_consent` | Backups: **NOT RUN**, no design (OPEN-16) |
| A repeated money request counts once (ADR-012) | PASS: `packages/circleup-db/tests/test_idempotency.py`, Expense `test_ledger` | **NOT RUN** through the real gateway and web app |
| Nothing lost or doubled after a restart (ADR-013, CU-166) | PASS for single parts: `test_jobs`, `test_delivery`, `test_durability` | **NOT RUN** for the whole system |
| Personal data erased within 30 days (OPEN-09) | **NOT RUN**: not built | **NOT RUN** |

## CI on the release commit

`b9066f59cf0fbc5bed26cae86271ba7976c374e4` on `release/v1.0.0`, 25 December 2026, 15:16 to 15:21 UTC, first attempt. Runs:
[pull request checks](https://github.com/Pranesh-I/CircleUp/actions/runs/51805639930),
[databases](https://github.com/Pranesh-I/CircleUp/actions/runs/51805640040),
[service images](https://github.com/Pranesh-I/CircleUp/actions/runs/51805640073),
[mTLS](https://github.com/Pranesh-I/CircleUp/actions/runs/51805639907),
[smoke](https://github.com/Pranesh-I/CircleUp/actions/runs/51805639974).

| # | Check | Shows | Result |
| --- | --- | --- | --- |
| 1 | `check (lint)`, `check (types)` | Style, workflows, Python types | PASS |
| 2 | `check (contracts)` | Generated files are current, no breaking change | PASS |
| 3 | `check (secrets)`, `check (deps)` | No secret in the history; no known hole in Python packages, with one approved exception | PASS |
| 4 | `unit-tests` on Python 3.12 and 3.13 | All tests of services, gateway and packages, except those that need Redis or storage | PASS |
| 5 | `web-verify` | Contract, lint, unit tests, build, browser tests in Chromium, against fakes | **FAIL**. PASS on [`e862ea1`](https://github.com/Pranesh-I/CircleUp/actions/runs/51804294345) with the same `apps/web`. [Cause](#the-failed-web-verify) |
| 6 | `compose-build-and-scan` | The whole stack builds and starts healthy; events survive a broker outage; images have no fixable HIGH or CRITICAL finding | PASS |
| 7 | `database-provisioning` | One role per database, TLS, Redis rights, storage; the tests of Location and Media that need them | PASS |
| 8 | `service-images-verify` | Not root, read-only, mTLS, clean stop | PASS |
| 9 | `mtls-transport-checks` | Foreign, missing and wrong certificates are refused | PASS |
| 10 | `repository-smoke-checks` | Repository layout | PASS |
| 11 | `pr-checks` | All jobs of the first run succeeded | **FAIL**, because of check 5 |
| 12 | `admin-verify` | The same as check 5, for the admin portal | PASS |
| 13 | `mobile-verify` | **Nothing here:** the mobile app is missing on this commit, so the job skips its steps and turns green | NOT RUN |

### The failed `web-verify`

- **Test:** `apps/web/tests/e2e/calls.spec.ts:265`, "explains a full call and one that has ended in the meantime".
- **Error:** `locator.click: Test timeout of 90000ms exceeded`, line 274, "Join call": "element was detached from the DOM, retrying".
- **Cause:** a race in the test. After "This call is full" the page asks the server again. The test ends the call at that moment and then clicks "Join call". If the
  page has already learned that the call is over, it has correctly removed the button, and the test waits for it until its time is up.
- **Not a fault of the app.** The same test failed once on pull request #37 and passed when repeated.
- **Evidence:** laptop 1 read the CI log. The cause fits the code of the test and the page (`call-room.tsx`). It was not reproduced here.
- **Open:** laptop 1 repairs the test. The result for `b9066f5` stays FAIL.

## Tests that CI does not run

None of them was repeated on `b9066f5`, so for this commit they are **NOT RUN**. The results are from earlier builds, as recorded in the status files.

| Test | Shows | Last result |
| --- | --- | --- |
| `tests/e2e/mvp` | Web app, gateway, Identity and Group together; Cognito is a stand-in | PASS, 17 of 17, 23 December ([record](../status/feat-mvp-gate.md)) |
| `tests/e2e/events` | Failed events are kept and can be sent again | PASS, 5 of 5, 23 December ([record](../status/feat-private-data-security.md)) |
| `tests/e2e/wave2` | Group, Location and Media together | PASS, 8 of 8, 25 December ([record](../status/test-wave-3-joint.md)) |
| `tests/e2e/wave3` | Seven services together; Identity, LiveKit and push are fakes | PASS, 7 of 7, 25 December ([record](../status/test-wave-3-joint.md)) |
| LiveKit check (CU-100) | Real sound, TURN, tokens, restart | PASS, except two cases that do not work on a single computer ([record](../status/feat-call.md#livekit-check-24-and-25-december-2026)) |
| Sign-in at the real Cognito | Web sign-in and sign-out | PASS on 23 December, with two open defects, WEB-1 and WEB-2 ([record](../status/feat-mvp-gate.md#open-defects-cognito-calls)) |

**Failures that are not explained.** Timing tests of Identity, Group, Call and Media failed now and then on busy computers and passed when repeated. Browser tests failed on the Windows
computer on 23 December and passed in CI. The status files name each one.

## Apps without a test on the real services

| Part | Result |
| --- | --- |
| Admin portal | PASS against fakes, in CI. With the real services: **NOT RUN** (CU-140) |
| Mobile app | **NOT RUN**: not in the repository's release |

## Before the review on 28 December

1. Repair the test that failed in `web-verify` (laptop 1), and run the check on the final commit.
2. Run CU-140 and the web app with the real services. This is the largest gap that needs no money and no provider.
3. Repeat `tests/e2e/mvp`, `wave2` and `wave3` on the final commit.
4. Try a call between two computers, then with a phone.
5. For each T-test that is run, record what the [baseline](baseline-v2.md#acceptance-and-completion) asks for: commit, environment, input, expected and actual
   result, time and evidence. Change its row here only then.
