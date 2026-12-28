# CircleUp V1 MVP scope and delivery

Status: APPROVED scope by Pranesh, 21 December 2026. Rules are defined in [business-rules-v1.md](business-rules-v1.md); original IDs and follow-ups in [baseline-v2.md](baseline-v2.md). V1 is the application release; v2 identifies the supplied architecture revision.

## Delivery constraints

| Item | Approved position |
| --- | --- |
| Developer | Pranesh, solo |
| Audience | Everybody aged 18+ with a verified email address (changed on 28 December 2026; before, only by invitation of an organization) |
| Country | India proposed for controlled pilot; confirm before public launch |
| Development deadline | 27 December 2026, IST |
| Review date | 28 December 2026, IST |
| Initial environment | Local Docker Compose first |
| Remote target | Secured staging; cost-efficient AWS options subject to approval |
| Budget | Not finalized; explicit approval required before paid provisioning/chargeable operations |

## Included and acceptance

| Requirement | Included V1 journey | Acceptance |
| --- | --- | --- |
| FR-01 | Shared-account web/mobile login, profile, 18+ eligibility, organizations and scoped roles | T-01 |
| FR-02 | Create/invite by link/email/phone, accept/decline, join/remove/transfer/leave; min 2/max 20 defaults | T-02 |
| FR-03 | Consented duration-based live location, one-time pin/map, stop/expiry and Redis-first persistence | T-03, T-04 |
| FR-04 | Private album, upload/validated share/download, thumbnails and quotas | T-05 |
| FR-05 | Equal/exact/percentage splits, balances, simplified debts and confirmed settlement tracking | T-06 |
| FR-06 | Ringing, audio/video, join/mute/leave and stable eight-person call, configurable caps | T-07 |
| FR-07 | Timed/place events, RSVP, reminders, call-or-notify | T-08 |
| FR-08 | Separate admin portal, scoped user/group/report administration and live rule changes | T-09 |
| Architecture | Eight domain services, private mTLS/gRPC, gateway, independent workers, databases per service | T-10 |
| NFR-01–NFR-05 | Latency, exact accounting, 5,000 users/500 calls, deployed apps, security/load/restore and operational evidence | T-02, T-04–T-07, T-09, T-11 |

Member web, separate admin web and Android/iOS-capable mobile remain in scope. Claim Android/iOS acceptance only for tested real-device coverage; store publication is not implied by a development build.

Excluded: school/minor onboarding, group-specific rule overrides, real money movement, call recording, screen sharing, AI/ML and unrestricted location history. Text chat was excluded too, until Pranesh asked for it on 26 December 2026 (CU-195). One currency per group ledger in V1.

## Deadline and completion

The original seven-day plan assumed parallel owners. Solo development replaces that staffing assumption, not the feature/quality commitments. Track feasibility, provider access and device availability under OPEN-14; report any incomplete acceptance honestly at the 28 December review. No unapproved reduction of scope or acceptance targets is implied by a working local demo.

All T-01–T-11 are NOT RUN. Done requires reviewed implementation, appropriate automated checks, operational readiness and evidence per requirement. Independent review arrangements for a solo developer remain OPEN-14; solo ownership does not establish that review gates passed. Remote deployment, full-scale load and provider integrations may be blocked until spend/access is approved.

## Review handoff

Provide build/commit identity, requirement/test traceability, pass/fail/not-run results, actual device/environment coverage, load/security reports, restore evidence, known limitations, remaining open decisions and rollback instructions. Review on 28 December follows the development deadline; it is not a claim of pre-deadline acceptance or a new automatic release date.
