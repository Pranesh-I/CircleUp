# Security report

State: 26 December 2026, release commit `db04913`. For the review on 28 December 2026.

**CircleUp is suitable for the demo on one laptop. It is not ready for a public launch.** The usual attacks from outside are covered by controls with automated tests.
The points to close before a launch are under [What to fix first](#what-to-fix-first).

**No penetration test has been run, and nobody independent has reviewed the system.** This report was written inside the project, with AI assistance, by reading the
code, the tests and the CI results. It does not replace either of the two.

## What was looked at

| Part | How |
| --- | --- |
| Eight services, gateway, web app, admin portal | [Threat model](threat-model/README.md) of 25 December (35 threats). Its open points were checked again in today's code |
| Android app | First look, by reading the code. **No security test on a phone** |
| Packages | Python and images: checks in CI. npm: `npm audit` run by hand on 26 December |
| Local Docker setup | Threat model and the checks in CI |
| AWS, real internet traffic | **Not assessed**: CircleUp is not deployed |

All 16 checks on GitHub passed for `db04913`, among them the search for secrets, the package check, the image scan and the check of encrypted connections between services.

## What is protected, and how

"Tested" means that an automated test of the project checks it.

| What | Control | State |
| --- | --- | --- |
| Sign-in | Cognito with PKCE, state and nonce. Every token's signature, issuer and expiry are checked (Identity `test_tokens.py`, web `sign-in.test.ts`) | Tested |
| Web session | Tokens stay on the server. The browser has only an `HttpOnly` cookie. Requests from other sites are refused (`gateway-access.test.ts`) | Tested |
| Scripts and framing in the browser | Content policy with a nonce per request; the pages cannot be shown inside another site (`config.test.ts`) | Tested |
| Access to a group | Group decides every action from one table of roles, on the server (`test_authorize.py`) | Tested |
| Removal or suspension | Calls, location and live streams end within 5 seconds (Location and Call `test_revocation.py`) | Tested with stand-ins for Identity and LiveKit |
| Location | Consent each time, at most 4 hours, only the latest position is kept, deleted within 1 hour (`test_consent.py`, `test_worker.py`) | Tested |
| Photos | Place and camera details removed, file type checked, links valid for at most 60 seconds (`test_cleaner.py`, `test_images.py`, `test_album.py`) | Tested |
| Money | Exact amounts, repeated requests count once, the other person confirms a payment (`test_ledger.py`, `test_settlements.py`) | Tested |
| Administrators | Only their own scope. The action and its audit entry are stored together (`test_moderation.py`, `test_rule_publishing.py`) | Tested |
| Between services | Encrypted connections with certificates on both sides, and a list of allowed callers per method (`test_server.py`, `test_principal.py`) | Tested, with the gap in S-01 |
| Data stores | Each service has its own database and account | Tested in CI |
| Containers | Not root, read-only, no extra rights | Tested in CI |
| Tokens on the phone | In Android's secure storage, readable only while the phone is unlocked, left out of backups | Read in the code only |
| Connections of the phone | Normal release builds allow HTTPS only | Read in the code only |

## Findings

The risk is an estimate: how bad it would be, and how easily it could happen, **if CircleUp were public**.

| ID | Finding | Risk | State |
| --- | --- | --- | --- |
| S-01 | **A compromised service can act for any user in some internal calls.** Some internal methods believe the account that the calling service names. The solution is approved ([ADR-016](adr/ADR-016-verified-user-between-services.md)) | High | Open, not built |
| S-02 | **No limit on requests per person or address** at the gateway. A flood, or many automatic attempts, is not slowed down there | High | Open |
| S-03 | **No independent review and no penetration test** | High | NOT RUN |
| S-04 | **Stored data is not encrypted on disk, and there are no regular backups.** One backup of the demo data, photos included, was restored on 26 December in a separate copy | High | Open |
| S-05 | **Account deletion does not reach Cognito.** It is in the release since 26 December (#61) and erases the data in all eight services, tried twice on a separate stack. The sign-in at Cognito must still be deleted by hand. Not tried there: photos, a running call and the real Cognito | High | Partly closed |
| S-06 | **Signing out may leave a token valid at Cognito** (WEB-2). The revocation failed once on 23 December. The cause is unknown, and it has not been shown to work since | Medium | Open |
| S-07 | **No HTTPS-only header (HSTS)** from the web app, admin portal or gateway | Medium | Open |
| S-08 | **No alarms.** Failed revocations and stuck messages are only written to the logs | Medium | Open |
| S-09 | **Certificates between services last 30 days** and nothing renews them. Those of the development setup expire on 21 January 2027 | Medium | Open |
| S-10 | **CI does not check npm packages.** By hand: web 0, admin 0, phone 9 (2 high, 7 moderate), see [below](#npm-packages-of-the-phone-app) | Medium | Open |
| S-11 | **The phone app installed for the demo allows unencrypted HTTP** to the phone's own address, which leads to the laptop through the USB cable. That build must never be published | Low in the demo, high if published | Accepted for the demo |
| S-12 | **An incoming call can be answered on a locked phone** by whoever holds it. The screen shows neither the group nor the caller by name | Low | To be decided |
| S-13 | **Screenshots are not blocked** in the phone app, also with map and photos open | Low | To be decided |
| S-14 | **The demo map comes directly from OpenFreeMap.** That provider sees the phone's address and the area it shows. The approved design goes through our own server | Low | Accepted for the demo |
| S-15 | **The age is declared, not verified** | Accepted for the pilot | OPEN-13 |

S-10 (phone part) to S-13 are new. The others were known from the threat model and the known limits.

### npm packages of the phone app

| Package | Comes through | Reported | Why the risk looks low |
| --- | --- | --- | --- |
| `domutils`, `css-select`, `css-what` | `react-native-svg` | High: a specially made drawing can block the app (GHSA-42h4-gpjh-8xhf, GHSA-67qx-9g9r-35qr) | The app draws only its own wallpapers this way, nothing from other people |
| `minimatch` | `expo`, build tools | Moderate: a specially made pattern takes very long (GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4) | Used while building, on a developer's computer |

The other reports are the same faults, counted again for the packages that contain them. The only repair offered today is a step back to much older versions. So: wait for an update and look again.

One known fault in a Python package is accepted: Pillow, CVE-2026-137940. CircleUp never loads the faulty part, and a test guards that ([SBOM](sbom/README.md#known-vulnerabilities)).

## What to fix first

**Before the demo:** nothing in this list stops it. Keep the laptop and its Wi-Fi private, and use test data only.

**Before anybody outside can reach CircleUp**, in this order:

1. **S-02 and S-07:** a request limit and HSTS. They are the first things an attacker on the internet would meet.
2. **S-05:** automate the deletion at Cognito, and try account deletion with photos and the real Cognito.
3. **S-06:** find out why the revocation failed, and prove it at the real Cognito.
4. **S-01:** build ADR-016.
5. **S-04:** encrypt the storage, back up every day, and practise a restore.
6. **S-08 and S-09:** alarms, and automatic renewal of certificates.
7. **S-03:** the independent penetration test, after the points above.

**Along the way:** add `npm audit` to CI (S-10), and decide on S-12 and S-13.

## Security tests that were not run

| Test | Result |
| --- | --- |
| Penetration test by somebody independent | **NOT RUN** |
| Automatic attack scan of the running web app and gateway | **NOT RUN** |
| Flood and load test (T-11) | **NOT RUN** |
| Restore that also repeats deletions (T-11) | **NOT RUN** |
| Security test of the phone app on a phone | **NOT RUN** |
| Admin portal with the real services | **NOT RUN** |
| Anything in AWS | **NOT RUN** |

The folder `tests/security` is empty. On 23 December, 17 attempts by strangers, members and unregistered people on the real services were all handled correctly, on an earlier build.
