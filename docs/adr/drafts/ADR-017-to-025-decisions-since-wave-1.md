# ADR-017 to ADR-025: decisions since Wave 1 (DRAFTS)

Status: **DRAFT**, 25 December 2026 (CU-168). These decisions stand in status files, but not in the [decision register](../README.md), which ends at ADR-015. The numbers are
provisional. Nothing here changes a decision; the text only records it.

**For Pranesh:** confirm each row. Three need more than that: **ADR-022** and **ADR-024**, for which no approval of the choice itself is recorded, and **ADR-025**, which nobody has decided.
After that the rows can be copied to the register. For OPEN-21 see [ADR-016](ADR-016-verified-user-between-services.md).

| ID | Decision | Decided | Source |
| --- | --- | --- | --- |
| ADR-017 | Only Identity holds the key for matching addresses | Pranesh, 23 December 2026 | [Identity](../../identity.md#contact-references) |
| ADR-018 | Photos lose their metadata; animated pictures are refused | Coordination chat, delegated by Pranesh, 24 December 2026 | [Media](../../status/feat-media.md#decisions) |
| ADR-019 | Only direct debts can be settled | Pranesh, 24 December 2026 | [Expense](../../status/feat-expense.md#decisions-by-pranesh-24-december-2026) |
| ADR-020 | LiveKit is built from its source; Call alone admits and removes | Approved with CU-100, 25 December 2026 | [Call](../../status/feat-call.md) |
| ADR-021 | The browser's call token goes to one address only | Pranesh, 25 December 2026 | [Web calls](../../status/feat-web-calls.md#decided-by-pranesh-25-december-2026-and-how-it-is-built) |
| ADR-022 | Map tiles come through CircleUp's own server, from OpenFreeMap | Conditions: Pranesh, no date recorded. **Provider: to confirm** | [Web locations](../../status/feat-web-locations.md) |
| ADR-023 | Quiet defaults for messages and planned calls | Pranesh, 24 December 2026 | [Notification](../../status/feat-notification.md), [Event](../../status/feat-event.md) |
| ADR-024 | Images stay on Alpine until the load test | Recorded 24 December 2026, **approver not recorded** | [Wave 2](../../status/test-wave-2-joint.md) |
| ADR-025 | Where web sessions are stored | **Open: a proposal** | [Web](../../status/feat-web.md#known-limits) |

"Tests" names automated tests in the service's `tests` folder. The acceptance tests are all **NOT RUN**
([table](../../requirements/requirement-tests.md)).

## ADR-017: only Identity holds the key for matching addresses

- **Context:** Group must know whether an invitation to an address is meant for the signed-in person, but should not learn that person's addresses.
- **Decision:** Identity turns an address into a reference with a secret key. Group stores and compares references.
- **Instead of:** a key in Group, which cannot work because Identity could not calculate the same value; a hash without a key, which can be guessed.
- **Consequences:** a stolen Group database reveals no address. If the key is lost, open invitations must be sent again. A compromised Group can still test guessed addresses, one
  logged call each.
- **Links:** FR-02, T-02. **Tests:** Identity `test_contact_references.py`.

## ADR-018: photos lose their metadata

- **Context:** a phone writes the place into a photo. Every group member could read it.
- **Decision:** Media removes everything except the picture, its orientation and its colours before publishing. Animated PNG and WebP are refused, because only the first picture
  would be checked.
- **Instead of:** publishing the original bytes, or compressing the picture again.
- **Consequences:** members do not get the exact original file. Phones' extra brightness data (HDR) is lost. The raw upload exists for seconds, at most about 80 minutes if it is never
  completed and its deletion does not fail.
- **Links:** FR-04, T-05. **Tests:** Media `test_cleaner.py`, `test_album.py`.

## ADR-019: only direct debts can be settled

- **Context:** the simplified list may suggest that A pays C, although A owes only B.
- **Decision:** a payment can be recorded up to what one person owes the other directly. The simplified list is a suggestion.
- **Consequences:** a suggested payment between people without a direct debt cannot be recorded. The web app says so. An expense with a former member can be voided, not changed.
- **Links:** FR-05, OPEN-09, T-06. **Tests:** Expense `test_settlements.py`.

## ADR-020: LiveKit is built from its source, and Call alone admits and removes

- **Context:** the official image v1.14.1 had 12 fixable HIGH findings. LiveKit by itself would open a room for any valid token.
- **Decision:** build the same release with a patched Go and network library. Only Call opens rooms. Seats are rows in PostgreSQL with a lease of 3 seconds, and a seat is free only when
  LiveKit confirms it.
- **Consequences:** CircleUp must rebuild it for every security fix, and should go back to an official image that passes the scan. If every Call process is down, nobody removes people
  from a running call. LiveKit forgets revoked tokens when it restarts, but its rooms are then gone too.
- **Links:** ADR-005, ADR-010, FR-06, T-07. **Tests:** Call `test_races.py`, `test_revocation.py`.

## ADR-021: the browser's call token goes to one address only

- **Context:** the browser connects to LiveKit directly, so it must hold a token. All other tokens stay on the server.
- **Decision:** the token is in memory only, lives 30 seconds, and is sent only to the configured `wss` address. Microphone, camera and this address are allowed on the call page only.
- **Consequences:** Chromium writes the token to that person's own developer console when a connection fails; a page cannot prevent it. On a developer's own computer `ws` is accepted,
  for antivirus programs that replace certificates. That must never be deployed.
- **Links:** FR-06, T-07. **Tests:** `apps/web/tests/e2e/calls.spec.ts`, `unit/call-connection.test.ts`. Other browsers: NOT RUN.

## ADR-022: map tiles come through CircleUp's own server

- **Context:** a map provider that the browser asks directly learns who looks at which place.
- **Decision:** the web server fetches the tiles from one fixed address, without cookies, tokens or addresses of people. The list of positions works without the map.
- **Consequences:** the provider still sees which areas CircleUp's server asks for, but not for whom. OpenFreeMap is free and gives no contract and no guarantee. Limits count for one
  web server only.
- **To confirm:** OpenFreeMap for the pilot. Look at it again before a public launch (OPEN-14).
- **Links:** FR-03, T-04. **Tests:** `apps/web/tests/unit/map-source.test.ts`, `e2e/location.spec.ts`.

## ADR-023: quiet defaults for messages and planned calls

- **Decision:** besides the list in the app only push is on; people switch email and SMS on themselves. Invitations and codes always go to their address. Reminders go to those who said
  yes or maybe, and to the creator unless they said no. If the creator has left, a planned call does not start and the members are notified.
- **Consequences:** without a push provider, a reminder is seen only in the app. No provider is chosen yet (CU-093 and CU-094 are blocked).
- **Links:** FR-07, ADR-014, T-08. **Tests:** Notification `test_delivery.py`, Event `test_reminders.py`.

## ADR-024: images stay on Alpine until the load test

- **Context:** the fast version of protobuf does not exist for Alpine. With 1,000 people sharing at once, permission checks sometimes took longer than their limit of 1 second, and
  sharing ended.
- **Decision:** no change before the review. Then measure in CU-162. First choice: build the fast version for Alpine; otherwise change the base image.
- **Consequences:** the target of 5,000 users (NFR-04) is not met today. More instances are needed in any case.
- **Links:** ADR-011, NFR-04, T-11. **Tests:** NOT RUN.

## ADR-025: where web sessions are stored (PROPOSED)

- **Context:** the member app and the admin portal keep sessions in the memory of one process. A restart signs everybody out, and a second server would not know the sessions. The limits
  for map tiles and live streams also count for each process.
- **Options:** (a) keep it, with one server for each app; (b) a shared, encrypted store such as Redis, with a user of its own; (c) an encrypted cookie, which cannot be withdrawn at
  once.
- **Proposal:** (a) for the review and a small pilot, (b) before a second server or a public launch.
- **Consequences of (b):** the web apps need a network path to Redis, which the port registry does not allow today. Compose and the registry are shared files.
- **Links:** NFR-04, T-11. **Tests:** NOT RUN for more than one server.
