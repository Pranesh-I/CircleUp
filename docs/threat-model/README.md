# Threat model (CU-164)

Status: **DRAFT** for review, 25 December 2026, for release commit `b9066f5`. Written from the code, the tests and the documents of this repository. It
covers the local Compose stack, the member web app and the admin portal. The mobile app and any AWS deployment are **not assessed**.

**Nobody independent has reviewed the system, and no penetration test has been run.** "Tested" below means that an automated test of the project
checks the control. For the test runs see the [requirement-to-test table](../requirements/requirement-tests.md).

## In short

The controls for the usual attacks from outside (stolen links, foreign groups, forged tokens, cross-site requests) exist and have automated tests. These
points stand between this state and a public launch:

| # | Open point | Risk | Tracked as |
| --- | --- | --- | --- |
| 1 | A compromised service can still name any user in some internal calls ([TM-21](#between-services)) | High | OPEN-21, [ADR-016](../adr/ADR-016-verified-user-between-services.md): approved, not built |
| 2 | Deleting an account is not built, so personal data cannot be erased on request | High | No task |
| 3 | No independent review and no penetration test | High | OPEN-14 |
| 4 | No general limit on requests at the gateway | High for a public address | No task |
| 5 | Volumes are not encrypted, there are no regular backups, and no restore has been tried | High | OPEN-16, T-11 |
| 6 | Certificates last 30 days and nothing renews them or warns. Those of the development stack expire on 21 January 2027 | Medium: an outage | No task |
| 7 | A token may stay valid at Cognito after sign-out (WEB-2) | Medium | Open defect |
| 8 | No HTTPS-only header (HSTS) from the web app or the gateway, and no edge proxy yet | Medium, before any deployment | No task |
| 9 | Nothing raises an alarm by itself: dead letters, failed revocations and `ALERT` log lines wait to be read | Medium | CU-153 |

The risk is an estimate by the author: the damage if it happens, and how easily it could.

## What is protected

| Asset | Where | Why it matters |
| --- | --- | --- |
| Live positions and pins | Redis, `location_db` | Physical safety of a person |
| Photos | Object storage, `media_db` | Private; may show other people |
| Date of birth, email address, phone number | `identity_db` | Identity and contact |
| Who is in which group, events, calls | `group_db`, `event_db`, `call_db` | Social relations and habits |
| Expenses and debts | `expense_db` | Money between people; must be exact |
| Reports and the audit log | `group_db` | Safety of the person who reports; evidence |
| Tokens and sessions | Web server memory, Cognito | Acting as somebody |
| Keys: the CA, workload certificates, LiveKit secret, contact reference key | Secret files | Acting as a service |

## Who might attack

- **A stranger** on the internet, with or without an account.
- **A member** who wants more than their group allows, or was removed.
- **A person close to the victim.** They may share a group or a device. For location this is the most important one.
- **An organization's administrator** who goes beyond their organization, or looks out of curiosity.
- **A compromised service, package or image.**
- **Somebody with access to the host.** Not defended against: whoever controls Docker reads secrets, volumes and memory.

## Trust boundaries

```text
 browser, phone
   |  1  HTTPS: session cookie (web) or access token (phone)
 web server ---- 1b ----> OpenFreeMap (map tiles, no user data)
   |  2  TLS, access token on behalf of the person
 gateway ------- 3 ------> Identity: who is this? -> Cognito keys
   |  4  mTLS + principal signed by Identity, 60 s
 eight services --- 5 ---> PostgreSQL, Redis, RabbitMQ, each with its own account
   |  6  signed links, room tokens
 object storage, LiveKit <--- browser and phone directly
```

| Boundary | What must hold |
| --- | --- |
| 1 Client to web server or gateway | Nothing that a client says about itself is believed except a verified token |
| 2–3 Gateway and Identity | Every request is checked against the current state of the account |
| 4 Service to service | The caller is a known workload that may call this method, for a user whom Identity has signed |
| 5 Service to data | A service reaches only its own data |
| 6 Direct links | Short-lived, for one object or one seat |

## Threats and controls

**State:** *Tested*: the control exists and automated tests check it. *Partly*: something named in the last column is missing. *Open*: no sufficient control.
Test files are in the `tests` folder of the service, unless a path is given. The admin portal has the same controls for sign-in, session and
requests, with tests of the same names in `apps/admin/tests`; it has no map, no photo upload and no calls.

### From outside

| ID | Threat | Control | Tests | State and what is left |
| --- | --- | --- | --- | --- |
| TM-01 | Forged, expired or foreign access token | Signature, issuer, expiry, token type and client checked by Identity | Identity `test_tokens.py`; `test_gateway.py`; real Cognito once on 23 December 2026 | Tested |
| TM-02 | Client names another user in a header or body | Client headers are dropped, and no public method takes the acting account | `test_client_cannot_choose_the_actor`, `test_clients_cannot_name_the_actor` | Tested |
| TM-03 | Script in a page steals the session (XSS) | Tokens stay on the server. Cookie is `HttpOnly`. Content policy with a nonce per request | `apps/web/tests`: `sign-in.spec.ts`, `config.test.ts` | Tested. A script that does run can still act as the person while the page is open |
| TM-04 | Request from another site (CSRF, clickjacking) | Exact `Origin`, CSRF token, `SameSite=Lax`, `frame-ancestors 'none'`, a fixed list of operations | `gateway-access.test.ts` | Tested |
| TM-05 | Sign-in is tampered with, or leads to a foreign site | PKCE, state, nonce, new session ID, allowed return paths only | `sign-in.test.ts`, `return-to.test.ts` | Tested against a fake provider |
| TM-06 | Session goes on after sign-out | Session ends here at once, then the refresh token is revoked with limited retries | `revocation.test.ts` | **Partly:** WEB-2. The real revocation failed once, and has not been shown to work since |
| TM-07 | First visit over HTTP is intercepted | None: neither the web app nor the gateway sends `Strict-Transport-Security` | None | **Open** before any deployment |
| TM-08 | Flood of requests | Limits on body size, page size, time and simultaneous calls. Own limits for invitations, contact codes, live maps, devices and map tiles | `test_gateway.py`, `test_addressed_invitations.py`, `test_live.py` | **Open:** no limit per person or address at the gateway, and no edge proxy. T-11 NOT RUN |
| TM-09 | Invitation link is guessed or used again | 256 random bits, only the hash is stored, one use, 7 days, can be withdrawn | Group `test_invitations.py`, `test_manage_invitations.py` | Tested. Whoever has an unused link can join: that is what a link is |
| TM-10 | Finding out whether somebody has an account | Same answer for an address with and without an account; strangers get the answer for an unknown group | `test_the_inviter_cannot_tell_whether_the_address_has_an_account`, `test_read.py` | Tested |

### From inside a group or organization

| ID | Threat | Control | Tests | State and what is left |
| --- | --- | --- | --- | --- |
| TM-11 | Member acts beyond their role | Group decides every action from one role table, with current rules | `test_authorize.py`: every cell of the table | Tested |
| TM-12 | Removed or suspended person keeps watching | Leases end access in at most 5 seconds, also if messages are lost | Location and Call `test_revocation.py`; `tests/e2e/wave2`, `wave3` | Tested with a fake Identity and LiveKit. If all Call processes are down, a running call goes on |
| TM-13 | Sharing a location without knowing it | Consent for each session, at most 4 hours, a bar on every page, stopping always works | Location `test_sharing.py`; `live-location.spec.ts` | Tested. **Left:** somebody with the person's unlocked device can start sharing. The bar is the only sign |
| TM-14 | Location kept longer than allowed | Only the latest position is stored, and deleted at the end; queued points are trimmed | `test_consent.py`, `test_worker.py`, `test_redis_backend.py` | **Partly:** no secure erasure on disk, and no design for backups (OPEN-16) |
| TM-15 | A photo reveals where it was taken | Metadata is removed before the photo is published | `test_cleaner.py` | Tested |
| TM-16 | Photo link is passed on | Valid for at most 60 seconds after the check | `test_album.py`, `test_storage.py` | Tested. A downloaded copy cannot be recalled |
| TM-17 | Harmful image file | Type, size and checksum checked; decoded in a separate process with limits; three formats only | `test_images.py` | Tested. One accepted exception in Pillow, see the [SBOM](../sbom/README.md#known-vulnerabilities) |
| TM-18 | Debts are changed, doubled or settled alone | Only the creator changes an expense; the other person confirms a payment; repeated requests count once; exact integers | Expense `test_ledger.py`, `test_settlements.py`, `test_money.py` | Tested |
| TM-19 | Administrator goes beyond their scope, or denies having done something | Roles read on every request, scope from stored data. The action and its audit entry are stored together, and entries cannot be changed | `test_admin_rules.py`, `test_moderation.py`, Identity `test_access.py` | Tested. The database's owner could still change the log. There is no second person for strong actions |
| TM-20 | Person under 18 registers | Declared date of birth is checked on the server; invitation only | `test_accounts.py` | **Partly, accepted for the pilot:** age is declared, not verified (OPEN-13) |

### Between services

| ID | Threat | Control | Tests | State and what is left |
| --- | --- | --- | --- | --- |
| TM-21 | A compromised service acts as any user | Public methods need a principal signed by Identity, valid for 60 seconds. Every internal method has a list of callers | `packages/circleup-grpc/tests/test_principal.py`, `test_client.py` | **Open (OPEN-21):** see the next table |
| TM-22 | A compromised gateway acts as a user | It cannot sign principals | The same | **Partly:** it sees the access tokens and principals of the requests it handles, and can use them while they are valid |
| TM-23 | Foreign program connects to a service | mTLS with a private CA, no published ports, private networks | `test_server.py`; CI `mtls-transport-checks` | Tested. There is no way to revoke a single certificate |
| TM-24 | A service reads another one's data | One database, role and broker user per service; limited Redis users; storage account only for Media | `verify-databases.mjs`, `verify-private-data.mjs`, `test_delivery.py` | Tested |
| TM-25 | Forged or repeated event | The broker checks the sender, and each event is applied once | `test_forged_or_malformed_events_are_rejected`, `test_event_is_applied_exactly_once` | Tested |
| TM-26 | Private data in logs | Logs hold IDs, methods and results | `test_access_log_has_no_identifiers_or_tokens`, `test_no_log_line_contains_a_coordinate`, others | Tested for the named fields |
| TM-27 | Forged LiveKit webhook, or an old call token | Signed webhooks that only cause a look at the room; 30-second tokens for one seat; tokens are revoked on removal | Call `test_webhooks.py`, `test_races.py` | Tested; tokens and removal once against a real LiveKit |

**What a compromised service could do (TM-21).** Read from the contracts and the code. These internal methods take the account from the request and do not
compare it with the signed principal:

| Method | Callers | A compromised caller could |
| --- | --- | --- |
| Group `Authorize` | Gateway, six services and the location worker | Learn the members and rules of any group whose ID and one member it knows |
| Group `AuthorizeSessions`, `AuthorizeProfiles` | Call and Location; Identity | Ask whether an account belongs to a group |
| Group `AuthorizeReportedPhoto` | Media | Little more: Media holds the photos already |
| Call `StartEventCall` | Event | Ring a group in the name of a member |
| Location `RevokeSharing`, Call `RevokeParticipants` | Group, Identity | End sharing and calls. Nothing can be read |
| Group `GetGroupName` | Notification | Read the name of any group whose ID it knows |
| Identity `GetProfilesForService` | Expense, Group, Notification | Read the name of any account whose ID it knows |
| Identity `GetDeliveryContacts` | Notification | Read verified addresses of any account whose ID it knows |
| Notification `SendNotification`, `SendDirectMessage` | Up to five services; Group and Identity | Send notices to any account, or a message to any address |

**Permissions that nothing uses.** A search of the code found no call for these entries of the caller lists. Removing them costs nothing and makes a
compromise less useful: gateway and location worker to `Authorize`; Notification to `CheckEligibility`; Expense, Group and Identity to
`SendNotification`. The lists are in the frozen contracts, so this needs approval.

Some internal calls run for nobody in particular, for example the lease check every second or a reminder at night. There is no proof of a user then.
[ADR-016](../adr/ADR-016-verified-user-between-services.md) says what to do: option C, approved on 25 December 2026, to be built after the review. **Until then this threat is open.**

### Operation and supply chain

| ID | Threat | Control | State and what is left |
| --- | --- | --- | --- |
| TM-28 | Known hole in a package or image | Locked versions with hashes, pinned images, `pip-audit` and Trivy on every pull request | **Partly:** npm packages are not checked in CI ([SBOM](../sbom/README.md#findings)) |
| TM-29 | Secret in the repository | Ignored folders, gitleaks over the whole history on every pull request | Tested in CI |
| TM-30 | Breaking out of a container | Not root, read-only, no capabilities, limits on memory and processes | Tested by `verify-service-images.mjs` in CI |
| TM-31 | Stolen disk or backup | None by CircleUp | **Open** |
| TM-32 | Data lost, or deleted data back after a restore | None | **Open** (OPEN-12, OPEN-16). Restore drill NOT RUN |
| TM-33 | Attack goes unnoticed | Structured logs with a request ID | **Open:** no alerts, no collector (CU-153) |
| TM-34 | Harmful change is merged | Pull requests with required checks | **Partly:** one developer, no independent reviewer (OPEN-14) |
| TM-35 | Development shortcut reaches production | `livekit-local.yaml` and `phone-gateway.yaml` work without TLS, are opt-in and listen on this computer only | **Partly:** nothing but the documentation prevents their use elsewhere |

## Security tests

| Test | Result |
| --- | --- |
| Automated tests named above | See the [requirement-to-test table](../requirements/requirement-tests.md) |
| 17 attempts by strangers, members and unregistered people on the real services (CU-048) | PASS on 23 December 2026, on an earlier build |
| Penetration test by somebody independent | **NOT RUN** |
| `tests/security` | **NOT RUN**: the folder is empty |
| Dynamic scan of the web app and the gateway, fuzzing of the API | **NOT RUN** |
| Flood and load (T-11) | **NOT RUN** |
| Restore with replay of deletions (T-11) | **NOT RUN** |
| Admin portal with the real services | **NOT RUN** (CU-140) |
| Mobile app: storage of tokens, screenshots, deep links | **NOT RUN**, not assessed |
| AWS: bucket rules, network, keys | **NOT RUN**: nothing is deployed |

## Keeping this up to date

Look at it again when a service gets a new caller, a new kind of personal data is stored, a provider is chosen, or anything becomes reachable from the internet.
