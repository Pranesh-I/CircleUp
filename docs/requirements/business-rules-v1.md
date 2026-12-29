# CircleUp V1 business rules

Status: APPROVED by Pranesh on 21 December 2026 through explicit approval of OPEN-01 through OPEN-12 in the Codex conversation. OPEN-17 through OPEN-20 were approved on 22 December 2026 and are detailed in [their own section](#lifecycle-region-moderation-and-storage-open-17-to-open-20). Group roles and final corrections were approved on 23 December 2026. This records product decisions, not legal clearance, implemented behavior or passing acceptance tests. The source architecture is v2; the application release is V1.

This is the authoritative detail for the approved rules. See the [requirements baseline and decision register](baseline-v2.md), [MVP scope](mvp-v1.md) and [architecture decisions](../adr/README.md). OPEN identifiers are preserved as decision history even after approval.

All acceptance tests T-01 through T-11 remain NOT RUN. Documentation approval does not satisfy their execution gates.

## Eligibility: OPEN-01 and OPEN-02

- Registration and group joining require completed age >=18, inclusive, with no global upper bound. Organizations may tighten the range but cannot lower the global minimum. Keep separate registration/join min/max fields; an absent maximum means unbounded before scope composition.
- Compute completed years using the server UTC calendar date. February 29 birthdays advance on March 1 in non-leap years. Recheck age on relevant protected actions; do not trust client-calculated age.
- Since 28 December 2026 anybody may register with a verified email or phone and a self-declared DOB. An invitation by an organization is optional, and the apps do not offer it. These factors do not verify age. Record age assurance as SELF_DECLARED; no verified-age badge or claim. Identity protects DOB; Group receives derived eligibility facts.
- School/minor onboarding is excluded from V1. Any future change needs a scope/rule revision and appropriate assurance/safety design.
- India is the proposed controlled-pilot country. Confirm country and appropriate public-launch age assurance/privacy requirements before public launch (OPEN-13). No public legal-compliance claim follows from this approval; do not collect identity documents ourselves under this pilot design.

## Rule composition and authority: OPEN-03 and OPEN-07

- Applicable scopes are GLOBAL, REGION and ORGANIZATION. Take the highest applicable minimum and lowest applicable maximum. A feature is enabled only if no applicable explicit scope denies it; absent fields inherit global defaults. Reject contradictory effective ranges atomically and retain the prior valid revision.
- Group Service owns immutable revisions, active scope pointers, audit and reports. Scope comes from stored trusted attributes. There is no standalone policy service or group-specific override in V1.
- Platform admins manage global and regional rules; organization admins manage only their organization. A group has one fixed region and at most one organization. A multi-organization user acting in a group follows that group's scope. Registration scope is defined under OPEN-19 below.
- Identity owns account/organization administration. Group checks membership/age/group size; each domain gets current Group authorization and enforces its own local invariants transactionally. Redis caches never grant authoritative permission.
- Rule edits require scoped authority, revision checking, valid effective bounds and an audit reason; commit the new immutable revision, audit and outbox together. No software release is needed.

## Group lifecycle: OPEN-04

- Default minimum is 2 and maximum is 20 active members, including the owner.
- Creation with one owner is PENDING; reaching two eligible members makes the group ACTIVE. Falling below the effective minimum makes it RESTRICTED.
- Below-minimum groups allow invitations, eligible joining, leaving, ownership management, authorized existing-record access and existing debt settlement. New ordinary feature activity is blocked. Existing-record access still requires membership, feature/privacy authorization or the explicit personal-ledger exception below; it never restores expired/revoked live location.
- Owner transfer and membership/capacity checks are atomic. An owner transfers before leaving, or closes the group if sole member. A group with other members cannot be closed. Leaving is never blocked just to preserve minimum size.

## Feature defaults and tightened limits: OPEN-05

| Setting | Approved V1 default |
| --- | --- |
| Feature switches | Location, images, expenses, calls and events enabled for eligible ACTIVE groups |
| Accepted image formats | JPEG, PNG and WebP; verify actual type |
| Maximum image bytes | 10,000,000 per file (decimal 10 MB) |
| Group image storage | 1,000,000,000 bytes of validated originals (OPEN-20) |
| Concurrent call participants | 8 per call |
| Maximum call duration | 3,600 seconds |

Tightened limits block new excess usage; do not automatically delete existing members/photos. Reduced call capacity removes the most recently joined participants until compliant. A shorter call duration is measured from the original start and ends an already-overdue call. Revalidate actual upload size, effective limits and quota before publication. Existing over-limit group members remain recorded but new operations follow current age/size/feature rules; historical record and safe-exit exceptions remain available. Other lifecycle edge cases are under OPEN-17 below.

The default call cap is eight, matching the source's at-least-eight test. It is configurable; a later approved higher cap requires corresponding capacity evidence.

## Rule changes and revocation: OPEN-06

- New authorization decisions read the committed current rules immediately. Previously admitted work may finish under its recorded revision except where a stricter safety/revalidation rule applies.
- Revoke affected active calls, location sharing and WebSocket access within 5 seconds of the committed rule/membership/account change. Measure commit-to-server-enforcement, including removal, suspension, feature disabling and tightened session limits.
- Signed photo download links expire within 60 seconds. Their existing-access window is distinct from the 5-second active-session SLA. Downloaded copies cannot be recalled.
- Required authorization dependency failures deny new protected actions. Stop-sharing, leave/end and logout remain possible with verified local ownership/session rules; do not trap the user.

## Location lifecycle: OPEN-08

- Offer 15-minute, 1-hour and 4-hour sessions; cap duration at 4 hours. Consent is explicit per session, with device permission, visible sharing status and stop control.
- Send approximately every 5 seconds while moving; retain only the latest position, not unrestricted history. One-time pins expire after 24 hours. Cache lifetime cannot exceed remaining consent/session lifetime.
- Stop/expiry immediately hides the position in authoritative access decisions. Remove raw coordinates from live databases, streams and caches within 1 hour of stop/expiry. Retention cleanup must cover pending/discarded entries and payloads without resurrecting stopped sessions; no raw coordinates in shared logs.
- Redis ingestion precedes worker SQL persistence. Queued receipts are not persisted-success claims. Idempotent processing, stop/session locks, post-commit ACK and authorized fanout remain mandatory.
- One-hour live-store cleanup is separate from isolated backup expiry. Backup treatment must meet OPEN-12 and OPEN-16; restore deletion/expiry markers before serving restored data.

## Leaving, settlement, deletion and moderation: OPEN-09

- Leaving removes access to group location, images, calls and events. The former member can see only their own expense obligations and necessary related settlement records, not the full group ledger or unrelated members' data.
- Either settlement participant may propose confirmation; the other confirms it. Confirmation records an accounting outcome, not a money transfer. Use exact integer minor units, balanced ledger entries, stable rounding and replay-safe transactions.
- Account deletion immediately disables access and initiates personal-data deletion within 30 days, subject to applicable retention obligations. Preserve necessary ledger consistency using a pseudonymous former-member reference. Retained fields and unfinished settlements are defined under OPEN-18 below. Legal retention periods stay under OPEN-13; do not invent one.
- Reports remain scoped. A report does not grant unrestricted GPS/photo access. Moderation roles and response times are defined under OPEN-18 below. Authorized removal/suspension actions must be audited.

## Lifecycle, region, moderation and storage: OPEN-17 to OPEN-20

Approved by Pranesh as decisions D2 to D10 and D12 (22 December 2026) and D1 and D11 (23 December 2026) of the [coverage report](../contract-coverage.md), with safeguards. These are rules to build. What is still to be built is listed per task in the [implementation requirements](implementation-requirements.md).

**Active sessions (OPEN-17)**

- When a group falls below its minimum, or a member no longer meets a tightened age range, the affected calls and location sharing end within 5 seconds of the commit. The member stays on record and may leave.
- The servers enforce this, within the [five-second budget](#five-second-revocation-budget) below. It does not depend on the app cooperating or on one message arriving. A removed participant cannot rejoin with an old call token.
- If two participants joined a call at the same moment and one must leave, the one with the higher account ID leaves.

**Region and organization membership (OPEN-19)**

- An account's region is that of the organization that first invited it, or India for somebody who registers without one. It is never chosen by the client, derived from the device or shown to other members.
- Registration applies the global rules, the region's rules and the inviting organization's rules. Joining a further organization also requires meeting that organization's current rules.
- A group takes its organization's region. A group without an organization takes its creator's. If the region is unknown, the action is refused.
- Organization administrators may invite people to, and remove them from, their own organization. They cannot suspend a platform account. Only platform administrators can.
- Organization administrators may list and withdraw their pending invitations. A member may leave an organization.
- Leaving or removal ends, from the next request on, every right that comes from the organization: the administrator role and with it access to the organization's members, groups, reports, reported photos, rules and audit log, and the right to create groups in it. The platform account stays. Group memberships stay too, because they come from a group invitation and not from the organization.
- The last administrator cannot leave, step down or remove themselves until another member with an active account is an administrator. An organization can still lose its last administrator through suspension or account deletion. A platform administrator then appoints a member, with a reason that is audited.
- An account may see the name and avatar of current and former members of a group it currently belongs to. Knowing an account ID is not enough. A former member sees only the name of the other person in their own debts and settlements, and an invited person only the name of the inviter.

**Account deletion (OPEN-18)**

- The group passes to the longest-standing eligible member: an active account that meets the group's current age rules, with the earliest join time. On a tie, the lower account ID.
- **Fallback:** if no member is eligible, the group closes. If eligibility cannot be checked because Identity is unavailable, the transfer waits and is retried. It is never guessed.
- The person's photos are deleted. Their events stay, without the creator. Audit entries stay and hold only the account ID.
- Amounts, currency, dates and a pseudonymous reference stay while the group exists and, after it closes, while a debt is outstanding. Everything else that identifies the person is removed.
- Open settlement proposals are cancelled. The debt stays visible to the people it concerns.
- Someone who left the group, but still has an account, may propose, confirm, reject and cancel settlements of their own debts. This gives no other access to the group.
- Closing a group, for any reason, does not cancel or hide a debt. The people it concerns can still see and settle it.

**Reports (OPEN-18)**

- A report has a category (harassment, inappropriate content, spam, safety, other) and a status: open, reviewing, resolved or dismissed. Aim for a first look within 24 hours.
- Administrators of an organization handle reports from its groups. Platform administrators handle reports from groups without an organization.
- They may view or delete only the reported photo, only while the report is open or being reviewed. No new link is issued once the report is closed, and a closed report cannot be reopened. A link expires at most 60 seconds after the access check, so one issued just before the report closed can still work for up to 60 seconds. It cannot be recalled.
- Every view and every deletion is audited. If the audit record cannot be stored, the action does not happen.

**Storage (OPEN-20)**

- 1 GB is 1,000,000,000 bytes per group. Thumbnails do not count and may appear after the photo.

**Group roles**

The full table is in the [coverage report](../contract-coverage.md#group-role-table-d1). In particular:

- Only the owner removes group members.
- The owner may delete another member's photo and end a call another member started. Both are audited.
- The owner may change, cancel or trigger another member's event. A changed time, place or start action, a cancellation and a trigger notify the creator. Changes and cancellations also notify everyone who answered yes or maybe.
- Only its creator changes or voids an expense.

**Repeated money requests**

- Adding an expense and proposing a settlement need an `Idempotency-Key`. The key counts per account, operation and group.
- The result is stored in the same transaction as the expense or settlement. The same key with the same request returns that result. The same key with a different request is refused with `IDEMPOTENCY_KEY_REUSED`.

**Domain events**

- Each service has its own RabbitMQ credentials, may publish only its own event types and may read only its own queues. Delivery is durable and consumers are idempotent.

## Five-second revocation budget

The five seconds start when the change is committed and end when the server has cut the access. They include polling, network and processing time, so no single step may use all of them.

Every active call seat, sharing session and open live stream holds a lease. A lease counts from the **start** of its last successful check, so a slow answer never extends it. A session without a valid lease ends.

| Step | At most |
| --- | --- |
| Lease after the start of the last successful check | 3.0 s |
| Cutting the access once the lease ends or a revocation arrives | 1.5 s |
| Reserve for timers and scheduling | 0.5 s |
| **Total** | **5.0 s** |

- Leases are renewed every 1.0 s, with a 1.0 s timeout per check. One failed check is therefore survived.
- Checks read committed data from Group and Identity, never a cache.
- The direct calls `RevokeSharing` and `RevokeParticipants`, and the `RulesChanged` event, normally cut access sooner. The lease is what guarantees the limit.
- **Consequence:** if Group or Identity cannot answer for about 3 seconds, all active calls, location sharing and live streams end. Users can start again once it is back. This is the price of refusing access when permission cannot be confirmed.

## Performance acceptance: OPEN-10

| Measure | Approved condition |
| --- | --- |
| Invite/join effective | p95 <2 seconds; persistence/membership effectiveness, separate from provider delivery |
| Location | Sender-to-peer map render p95 <3 seconds, synchronized clocks |
| Call connection | p95 <5 seconds; measure actual media-ready state |
| Photo sharing | 10,000,000-byte image, p95 <5 seconds from upload start to another authorized member downloading the validated original |
| Network profile | 25 Mbps uplink, 50 Mbps downlink, 100 ms RTT, 1% packet loss; also report real-device 4G results |
| Steady workload | 30 minutes after ramp-up; 5,000 connected users, 500 calls with 8 participants each and 1,000 location sharers at 5-second updates |
| Errors | <1% unexpected operation failures; expected authorization/validation failures reported separately |
| Functional call stability | No unplanned disconnect in the eight-person functional call test |
| Financial correctness | Exact to smallest currency unit; no floating-point ledger arithmetic |

Declare actual video bitrate, API mix, network shaping method and stability duration before the run (OPEN-15). Identify overlapping users across the 4,000 call participants and 1,000 sharers; do not imply 9,000 distinct users. Declare any difference between render latency of an accepted sample and freshness from physical movement at a five-second cadence. These are acceptance targets; no measurements have passed. Large load runs require approved infrastructure/spend.

## Delivery and spending: OPEN-11

- Solo developer and decision owner: Pranesh. Development deadline: 27 December 2026. Review: 28 December 2026. Schedule tracking uses Asia/Kolkata (IST), retaining the source's deadline timezone.
- Preserve all eight FRs and web/mobile/admin scope. Actual Android and iOS device evidence is required to claim both platforms passed. Missing capacity/device access is an explicit blocker, not a scope waiver.
- Prioritize local Docker Compose development and cost-efficient AWS design. Secured remote Compose staging and production ECS/managed-service capacity are conditional on explicit provisioning approval and evidence.
- Hosting budget is NOT FINALIZED. Do not provision paid resources or run chargeable cloud/provider/load operations without Pranesh's approval. Paid/free-trial services with potential charges are not automatically authorized. No infrastructure has been provisioned by this documentation task.
- Prefer managed LiveKit for a pilot only if budget and provider access are approved. Use a local LiveKit development environment meanwhile. Final hosting/provider selection and detailed solo feasibility are OPEN-14; the fixed deadline does not prove feasibility or waive acceptance gates.

## Recovery and retention: OPEN-12

- First-release business-data RPO: 15 minutes. RTO: 2 hours. Validate with an isolated restore drill and timestamped evidence.
- Retain encrypted backups for 7 days. This is an approved target requiring an implementation plan; local Compose alone does not prove recovery or provide production-equivalent availability.
- Reapply deletion/expiry records before restored data becomes accessible. Keep backups isolated from ordinary reads; location must have compatible retention treatment. Required deletion-marker retention, storage and recovery procedure remain OPEN-16.
- These are first-release objectives. Any stronger production promise requires a separate approved decision and measured restore/capacity evidence.
