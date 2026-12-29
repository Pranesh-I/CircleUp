# CircleUp v2 requirements and scope baseline

Status: APPROVED V1 requirements and business-decision baseline by Pranesh on 21 December 2026. OPEN-01 through OPEN-12 were explicitly approved in the Codex conversation. OPEN-17 through OPEN-20 were approved on 22 December 2026. Remaining uncertainties are OPEN-13 through OPEN-16. OPEN-21 is a public-launch security gate. Approval does not establish implementation, deployment or passing acceptance evidence.

## Source and ID convention

Source: `CircleUp_Architecture_V2_Detailed.pdf`, design baseline 21 December 2026, 40 pages. SHA-256: `1399e6745d93f90c2835a681ecaefd0454747a860b4366713560938c57aea2d4`. Page references below use the PDF's printed page numbers.

The PDF is marked **PROPOSED DESIGN**. Pranesh's subsequent V1 approval supplies the business choices below and takes precedence where it refines the PDF. It cites a problem statement and v1 architecture that were not used as independently verified sources for this baseline. Its reference snippets and delivery instructions are design context, not executable configuration or authorization to deploy.

Preserve the source namespaces:

| Namespace | Meaning | Source |
| --- | --- | --- |
| FR-01–FR-08 | Functional requirements | p. 3 |
| NFR-01–NFR-05 | Non-functional requirements | p. 3 |
| T-01–T-11 | Planned acceptance tests | p. 37 |
| CU-001–CU-012 | Implementation epics, not requirement IDs | p. 39 |
| ADR-001–ADR-008 | Architecture decisions | p. 40; [decision register](../adr/README.md) |
| OPEN-01–OPEN-12, OPEN-17–OPEN-20 | Approved business decisions; identifiers retained for history | This document and [business rules](business-rules-v1.md) |
| OPEN-13–OPEN-16, OPEN-21 | Remaining implementation/public-launch uncertainties and gates | This document |

Do not renumber source IDs or treat an implementation epic as proof that its requirements passed. Add new requirements under new IDs with a recorded scope change.

## MVP / first release scope

The source does not define a smaller MVP. Pranesh approved the full first-release scope, which includes **all eight functional requirements**, member web, Android/iOS-capable mobile, a separate admin portal, eight independently deployable domain services, gateway, workers, and acceptance evidence (pp. 1, 3, 28, 37–40). A narrower demo or implementation slice requires an explicit scope decision; it does not silently replace this baseline.

| ID | Required behavior | Owning service(s) | Acceptance IDs |
| --- | --- | --- | --- |
| FR-01 | Registration/login, profile, age eligibility, organizations and roles; same account on web/mobile | Identity; Group supplies registration rules | T-01 |
| FR-02 | Create group; link/email/phone invite or add flow with accept/decline; remove, transfer ownership, leave | Group; Notification delivers invites | T-02 |
| FR-03 | Duration-based live location and one-time pin, map display, stop at any time | Location; Group authorizes | T-03, T-04 |
| FR-04 | Upload/share/download images, shared album, thumbnails, file and group storage limits | Media | T-05 |
| FR-05 | Equal/exact-amount/percentage expense splits, balances, debt simplification and settlement tracking | Expense | T-06 |
| FR-06 | Browser/mobile group audio/video, ringing, join/leave/mute, at least eight stable participants | Call; Notification; LiveKit infrastructure | T-07 |
| FR-07 | Timed/place events, RSVP yes/no/maybe, reminders, call-or-notify action | Event; Notification; Call | T-08 |
| FR-08 | Global/region/organization admin rules for group size, age, features, images/storage and call caps; user/group/report management; changes without release | Group owns rules/groups/reports; Identity owns accounts/organizations; domain services enforce local limits | T-09 |

| ID | Required target / evidence | Acceptance IDs |
| --- | --- | --- |
| NFR-01 | Invite/join effective p95 <2 s; live location sender-to-peer render p95 <3 s | T-02, T-04 |
| NFR-02 | Call connection p95 <5 s on the approved network profile; stable audio with at least eight participants | T-07 |
| NFR-03 | 10,000,000-byte photo shared p95 <5 s on the approved network profile, with real 4G results also reported; financial totals exact to the smallest currency unit | T-05, T-06 |
| NFR-04 | Server-side age/group-size checks on every relevant action; 5,000 concurrent users and 500 active calls | T-09, T-11 |
| NFR-05 | Deployed apps, requirements/traceability, automated tests, performance/security reports, dashboards, runbooks and restore drill | T-11; release checklist |

T-10 additionally proves the architecture gates: eight domain containers, private ports, gateway, gRPC/mTLS, Redis-to-SQL location pipeline, protected review workflow and CI. It supplements the functional tests.

Explicit exclusions (p. 3): text chat, actual money movement, call recording, screen sharing, AI/ML and unrestricted location history. "Unless the BA adds a requirement": Pranesh added text chat on 26 December 2026 (CU-195). Settlement tracking records accounting outcomes; it does not process payments. Expense v1 uses one currency per group ledger (p. 24).

Local Docker Compose development comes first. Secured remote staging and production ECS/managed infrastructure require explicit paid-resource approval and capacity/cost evidence. Budget is not finalized. This distinction does not waive NFR-04. An APK or Expo development build does not prove iOS release/store approval; report actual device coverage.

Detailed approved [business rules](business-rules-v1.md) and [MVP/delivery scope](mvp-v1.md) define the values, lifecycle and constraints. All eight functional requirements remain in scope.

## Approval record: OPEN-01 through OPEN-12, OPEN-17 through OPEN-20

Approver: Pranesh. Approval recorded: 21 December 2026. Evidence: explicit user instruction, "I approve all 12 proposed decisions (OPEN-01 to OPEN-12) for CircleUp V1," followed by the constraints below. This closes the original business decisions without renumbering them. OPEN-17 through OPEN-20 were approved on 22 December 2026 as D2 to D10 and D12 of the [coverage report](../contract-coverage.md). D1 and D11 followed on 23 December 2026.

| ID | Status | Approved decision | Traceability |
| --- | --- | --- | --- |
| OPEN-01 | APPROVED | Registration/join 18+, inclusive, no upper global bound; UTC completed age, March 1 for leap-day birthdays in non-leap years | FR-01/02/08; NFR-04; T-01/02/09 |
| OPEN-02 | APPROVED, changed by Pranesh on 28 December 2026 | Anybody with a verified email address and a declared DOB may register. No organization is needed. Age remains self-declared; no school/minor onboarding | FR-01/08; T-01/09; OPEN-13 |
| OPEN-03 | APPROVED | Strictest applicable scoped bounds/features; inherit missing values, reject contradictory ranges | FR-08; T-09; ADR-006 |
| OPEN-04 | APPROVED | Groups min 2/max 20 including owner; PENDING/ACTIVE/RESTRICTED; safe exits and authorized records/settlement remain available | FR-02/05/08; T-02/06/09 |
| OPEN-05 | APPROVED | All five features enabled for eligible active groups; JPEG/PNG/WebP, 10,000,000-byte image, 1 GB/group, 8 call seats, 60 minutes; no automatic member/photo deletion | FR-04/06/08; T-05/07/09; OPEN-17/20 |
| OPEN-06 | APPROVED | Current committed rules on next authorization; active revocation <=5 s; signed download links <=60 s | FR-03/04/06/08; T-03/05/07/09 |
| OPEN-07 | APPROVED | Global/region/org rules; no group overrides; platform admins own region/global; org admins own their org; fixed group region and at most one org | FR-01/02/08; T-01/02/09; OPEN-19 |
| OPEN-08 | APPROVED | Location duration options 15 min/1 h/4 h; max 4 h; ~5 s moving updates; latest-only; pins 24 h; immediate hiding and live-store raw-coordinate cleanup <=1 h after stop/expiry | FR-03; T-03/04; ADR-004; OPEN-16 |
| OPEN-09 | APPROVED | Departed-member personal obligations only; two-party settlement confirmation; immediate disable on account deletion and initiation of personal-data deletion within 30 days subject to retention obligations; scoped moderation | FR-01/02/05/08; T-01/02/06/09; OPEN-18 |
| OPEN-10 | APPROVED | p95 latency targets; 25/50 Mbps up/down, 100 ms RTT, 1% loss; 30-minute steady mixed load; <1% unexpected failures; no unplanned disconnect in eight-person functional test | NFR-01/02/03/04; T-02/04/05/06/07/11; OPEN-15 |
| OPEN-11 | APPROVED | Solo Pranesh; India proposed controlled pilot; local Compose first; budget unfinalized, no paid provisioning without approval; development 27 December 2026, review 28 December 2026 IST; full scope retained | NFR-05; T-10/11; ADR-005/007/008; OPEN-13/14 |
| OPEN-12 | APPROVED | First-release RPO 15 min/RTO 2 h; encrypted backups retained 7 days; isolated restore and deletion/expiry replay before exposure | NFR-05; T-11; ADR-003/008; OPEN-16 |
| OPEN-17 | APPROVED | Lifecycle edge cases: calls and sharing end within 5 s below minimum or on age-out; tie-break by higher account ID | OPEN-04/05/06, T-02/03/07/09 |
| OPEN-18 | APPROVED | Retained financial fields, ownership transfer with closing as fallback, unfinished settlements, moderation roles, 24-hour first look. Legal retention periods stay under OPEN-13 | OPEN-09, T-06/09 |
| OPEN-19 | APPROVED, extended on 28 December 2026 | Region of the first inviting organization, or India (setting `CIRCLEUP_PUBLIC_REGION`) for people who register without one. Never chosen by the client; unknown region is refused | OPEN-01/03/07, T-01/09 |
| OPEN-20 | APPROVED | 1 GB is 1,000,000,000 bytes; thumbnails do not count and may appear later | OPEN-05/10, T-05 |

All values above are product choices, not values inferred as approved from PDF examples. The [business rules](business-rules-v1.md) are the detailed behavioral authority; the [MVP scope](mvp-v1.md) records release constraints. Existing FR/NFR/T/CU/ADR IDs retain their meanings.

## Remaining open decisions

These follow-ups preserve the 12 approvals. They must be resolved before the affected implementation, test or public-launch claim. OPEN-21 is an approved security gate rather than a question. These follow-ups do not authorize paid operations or reduce approved scope. Pranesh is decision owner unless he assigns a reviewer.

| ID | Status | Remaining question / resolution needed | Gate / affected IDs |
| --- | --- | --- | --- |
| OPEN-13 | OPEN | Confirm India/public launch country, applicable age assurance/privacy/retention requirements and public-launch readiness; pilot self-declaration is not verified age | Before public launch; FR-01/03/08, OPEN-02/09 |
| OPEN-14 | OPEN | Set budget ceiling, approve exact provider/hosting spend, obtain credentials/device access, select managed/self-hosted remote LiveKit, confirm solo work plan and independent reviewer | Before paid provisioning or delivery/review claims; OPEN-11, ADR-005/007/008, T-10/11 |
| OPEN-15 | OPEN | Fix reproducible API mix/rates, video bitrate/resolution, ramp, user overlap, network shaping, functional call duration and load-call stability metrics; distinguish accepted-sample latency from physical freshness | Before performance test acceptance; OPEN-10, T-02/04/05/07/11 |
| OPEN-16 | OPEN | Design live-coordinate cleanup, isolated seven-day backups, recoverable deletion/expiry markers and restore replay. Identify coverage for pending stream payloads and prove deletion is not undone by restore | Before retention/recovery acceptance or real location pilot; OPEN-08/12, T-03/11 |
| OPEN-21 | GATE | Services must be able to verify which user a request acts for, and that the user is authorized, without trusting the calling workload. mTLS and caller lists alone are accepted for local development only (23 December 2026). CU-029 builds it in Wave 1; the gate stays until that is verified | Before public launch; ADR-002/009, NFR-04, CU-029 |

## Acceptance and completion

Business approval for OPEN-01 through OPEN-12 and OPEN-17 through OPEN-20 is complete. Follow-up gates above remain open. All T-01 through T-11 remain **NOT RUN**. The repository is a scaffold; documentation approval is not implementation or release acceptance.

For each test record requirement IDs, environment/build SHA, inputs/workload, expected outcome, actual outcome, timestamp, evidence link and PASS/FAIL/NOT RUN. Use PDF p. 37 scenarios and the approved rule/performance refinements, including negative authorization, concurrent last-slot joins, stop/replay, exact rounding, immediate edits, load and restore.

Before review on 28 December 2026, report actual completion against the 27 December 2026 development deadline, device coverage, blockers and remaining decisions. Record future decisions with approver/date, selected values and affected requirement/test/ADR IDs. No commit, paid provisioning or deployment is implied by this documentation approval.
