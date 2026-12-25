# ADR-016: verified user between services

| | |
| --- | --- |
| Status | **APPROVED: option C. NOT BUILT.** OPEN-21 stays open |
| Approved by | Pranesh, 25 December 2026, to be built only after the review on 28 December 2026 |
| Task, requirement | CU-164, [OPEN-21](../requirements/baseline-v2.md#remaining-open-decisions), NFR-04 |
| Changes | Completes CU-029, which replaced ADR-009. ADR-002 stays |

## Context

OPEN-21 asks that a service can verify which user a request acts for, and that this user is allowed to, **without trusting the calling service**.

- **Done (CU-029):** Identity signs a principal, valid for 60 seconds. Every public method needs it and every service verifies it.
- **Not done:** internal methods take the account from the request and do not compare it with the principal. Group's `Authorize` returns the members of a group
  for any account that is named. The [threat model](../threat-model/README.md#between-services) lists every such method.
- **Why it is not one line of code:** some work has no user. Leases are checked every second, and reminders and planned calls run later. Jobs therefore
  carry no principal. A check that applies only when a principal is present does not stop an attacker, who simply leaves it out.

## Options

| | Option | Closes OPEN-21? | Cost |
| --- | --- | --- | --- |
| A | Leave it. Caller lists and mTLS only | No | None |
| B | Refuse if a principal is present and names somebody else | No. It finds mistakes, not attacks | Small: the shared library |
| C | **User work needs the principal; background work gets its own, narrower methods** | Mostly. What is left is written down and accepted | Medium: contracts, Group, Identity and the services that call them |
| D | C, and Identity also signs a permit for later work ("may start this event's call until 18:00") | Yes, for planned calls too | Large: a new kind of token, its storage and its withdrawal |

## Decision: C

1. `Authorize`, `AuthorizeProfiles` and `AuthorizeReportedPhoto` take the account from the verified principal. The field in the request must match or be empty.
2. Background work uses a new method that only Event, Call and Notification may call. It answers yes or no, and gives the members only where they are needed
   to ring or remind.
3. `GetProfilesForService` needs a principal, and returns only names that this user may see under the existing rules.
4. `StartEventCall` needs the principal if a person starts the call now. A planned start stays without one, and Call asks Group whether the event's
   creator may start it, as today.
5. Unused entries of the caller lists go.

**Risk that stays, to be accepted in writing before OPEN-21 is closed:** a compromised Event can ring a group in its creator's name. A compromised Notification can read the addresses that it needs to
send to. A compromised Group or Identity can end sessions. A compromised gateway can act for people while it handles their requests.

## Consequences

- The contracts and the shared library are frozen and must both change. They stay frozen until the work starts after the review.
- Old and new services cannot be mixed during the change. Deploy them together, or accept both forms for one release.
- Lease checks do not get slower, because `AuthorizeSessions` stays as it is.

## When

**Not before the review on 28 December 2026.** It changes how every service asks for permission, and nothing is public yet. Until it is built **and somebody independent has
checked it**, the gate OPEN-21 stays closed: no public launch.

## Tests needed

Each NOT RUN, because nothing is built.

- For every service and internal method: another user's account, no principal, an expired one, and one that was recorded earlier.
- Every background job still works after a restart, without a principal.
- The caller lists equal what the code uses.
- T-09, T-10 and T-11 again.
