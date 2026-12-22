# Contract coverage report (CU-016, CU-017)

Status: **D2 to D10 and D12 approved by Pranesh on 22 December 2026. D1 and D11 are
waiting for approval.** The contracts are not frozen until then.

This report compares the contracts in `proto/` with the
[requirements](requirements/baseline-v2.md), [business rules](requirements/business-rules-v1.md),
[ADRs](adr/README.md) and all 40 pages of `CircleUp_Architecture_V2_Detailed.pdf` ("PDF").
Where the PDF and the approved business rules differ, the business rules win.

- **Covered:** the contract can express everything the documents ask for.
- **Partial:** part of it depends on an open decision.
- **Missing:** nothing expresses it.

Covered does not mean built. Every method still returns `UNIMPLEMENTED`, no service
sends or receives an event yet, and T-01 to T-11 are NOT RUN.

## Result

| Service | Covered | Partial | Missing |
| --- | --- | --- | --- |
| Identity | 9 | 0 | 0 |
| Group | 9 | 1 | 0 |
| Expense | 4 | 0 | 0 |
| Location | 4 | 0 | 0 |
| Media | 4 | 0 | 0 |
| Call | 4 | 0 | 0 |
| Event | 3 | 0 | 0 |
| Notification | 3 | 0 | 0 |
| **Total** | **40** | **1** | **0** |

## Decisions

Approved rules are written out in the
[business rules](requirements/business-rules-v1.md#lifecycle-region-moderation-and-storage-open-17-to-open-20).

| ID | Decision | Status |
| --- | --- | --- |
| D1 | The [group role table](#group-role-table-d1) | **Open** |
| D2 | Organization administrators remove people from their own organization. Only platform administrators suspend accounts | Approved |
| D3 | Region comes from the first inviting organization, or the creator for an independent group. Unknown region is refused | Approved |
| D4 | After account deletion the longest-standing eligible member becomes owner. If there is none, the group closes. Photos go, events stay without the creator | Approved |
| D5 | Financial records stay with a pseudonymous reference. Former members settle their own debts only | Approved |
| D6 | Report categories and the reviewing status. Reported photos: organization administrators in their organization, platform administrators for independent groups | Approved, in the contract |
| D7 | Calls and sharing end within 5 seconds, enforced by the servers | Approved |
| D8 | 1 GB is 1,000,000,000 bytes, without thumbnails | Approved |
| D9 | RabbitMQ credentials per service, shared outbox and inbox code | Approved, built and tested: [domain events](domain-events.md) |
| D10 | List and withdraw organization invitations; leave an organization | Approved, in the contract |
| D11 | The [differences from the PDF](#differences-from-the-pdf-d11) | **Open** |
| D12 | A group closes only when the owner is its last member | Approved, in the contract |

## Group role table (D1)

Rows marked PDF come from the architecture, rows marked Rule from the approved business
rules. All others are proposals. "Own" means the person who uploaded, added, started or
created the item.

### While the group is active

| Action | Member | Owner | Source |
| --- | --- | --- | --- |
| View the group, its members and its rules | Yes | Yes | PDF |
| Edit the name and description | No | Yes | Proposal |
| Invite; list and withdraw invitations | No | Yes | PDF |
| Remove a member | No | Yes | PDF p. 10, see below |
| Transfer ownership | No | Yes | PDF |
| Close the group | No | Only as the last member | Rule |
| Leave the group | Yes | After a transfer, or by closing | Rule |
| Report a member, photo or the group | Yes | Yes | Proposal |
| Share own location; stop sharing | Own | Own | Rule |
| View shared locations and pins | Yes | Yes | PDF |
| Add a pin | Yes | Yes | Proposal |
| Delete a pin | Own | Own | Proposal |
| Upload a photo | Yes | Yes | Proposal |
| View and download photos | Yes | Yes | PDF |
| Delete a photo | Own | Any | Proposal |
| Add an expense | Yes | Yes | Proposal |
| View expenses and balances | Yes | Yes | PDF |
| Change or void an expense | Own | Own | Proposal |
| Propose a settlement | Own debts | Own debts | Rule |
| Confirm or reject a settlement | The other participant | The other participant | Rule |
| Cancel a proposed settlement | The proposer | The proposer | Proposal |
| Start, join, decline or leave a call; mute oneself | Yes | Yes | Proposal |
| End a call for everybody | Own | Any | Proposal |
| Create an event | Yes | Yes | Proposal |
| View and answer an event | Yes | Yes | PDF |
| Change, cancel or trigger an event | Own | Any | Proposal |

### People who are not members

| Person | May do | May not do |
| --- | --- | --- |
| Former member | See their own debts and settlements; propose, confirm, reject and cancel settlements of those debts | Anything else in the group |
| Invited person | See the invitation preview; accept or decline | See members or content |
| Organization administrator, in their organization | See group details; suspend and reinstate a group; handle reports; view or delete a reported photo while its report is open; edit the organization's rules; read its audit log | Read other photos, locations, expenses, calls or events; join without an invitation; suspend an account; act in another organization |
| Platform administrator | See group details; suspend and reinstate any group; suspend accounts; handle reports and reported photos of independent groups; edit global and regional rules; read the audit log | Read other group content; view or delete a reported photo of an organization's group |

The PDF contradicts itself on one point: page 10 lets only the owner remove a group
member, page 15 also mentions an administrator. I propose owner only. Administrators can
suspend the group instead.

An administrator who is also a member has the member's rights as well, never more.

### In other group states

| State | Allowed | Refused |
| --- | --- | --- |
| Pending or restricted (too few members) | View existing content; invite, join, leave and remove; edit and transfer the group; delete photos and pins; correct or void an expense; settle debts; cancel an event | Share location, add pins, upload photos, add expenses, start or join calls, create, change, trigger or answer events |
| Suspended by an administrator (proposal) | Leave; stop sharing; settle own debts; administrators may reinstate it and handle its reports | Everything else, for members and the owner. Calls and sharing end within 5 seconds |
| Closed | Settle own debts | Everything else |

A disabled feature, or a member outside a tightened age range, is refused in the same
way. Stopping sharing, leaving a call and leaving the group always work.

Group decides membership, role, state and rules through `Authorize`. The owning service
then checks "own" against its record, and uses the group status and role that `Authorize` returns.
The table therefore needs no contract change.

## Differences from the PDF (D11)

| # | PDF | V1 contract | What it means for V1 | Recommendation |
| --- | --- | --- | --- | --- |
| 1 | The gateway also passes a signed token naming the user | The gateway passes the account as call metadata. Services trust it because of mTLS and the list of callers per method | Users notice nothing. If the gateway or another allowed caller were taken over, it could act as any user on the methods open to it. A signed token would limit that. It can be added later without changing messages | Accept. Add before a public launch |
| 2 | Removing a member sends a `group.member_removed` event | Group calls `RevokeSharing` and `RevokeParticipants` directly and retries until they succeed | Removal is quicker to enforce and easier to measure against 5 seconds. Group must know which services to call, so a future service that cares about removals needs a change in Group | Accept |
| 3 | Live updates travel through Redis to the gateway | The gateway opens a gRPC stream to Location or Notification | The gateway stays off the data network. Each viewer holds an open stream, so capacity at 5,000 users is unproven until the load test. After a restart, clients reconnect and reload | Accept, check in the load test |
| 4 | `Idempotency-Key` is required on repeatable writes | It is optional | A client that omits it and retries after a timeout can create a duplicate. For an expense or settlement that means a wrong balance until someone corrects it | **Do not accept as is.** Require it for `CreateExpense` and `ProposeSettlement`, keep it optional elsewhere, and let our apps always send it |
| 5 | A new photo appears live in the album | No live update. The app reloads the list | Others see a new photo when they open or refresh the album. The 5-second photo target still applies, but measures when the photo can be downloaded, not when it appears unprompted | Accept. The app refreshes while the album is open |

Building the event library (D9) made two more differences concrete. Please decide them together with D11:

| # | PDF | V1 | What it means for V1 | Recommendation |
| --- | --- | --- | --- | --- |
| 6 | Celery workers and a scheduler for background jobs, with queues such as `media.upload_verified` and `event.reminder_due` | A small consumer in each service for events between services. A service runs its own jobs, such as thumbnails and reminders, from its own database | Fewer containers, and each event changes the database only once. We maintain this code ourselves, and each track must build its own timed jobs | Accept |
| 7 | Ringing and reminders are requested through RabbitMQ (`call.ring`) | Services call `SendNotification` and retry | A caller must store and retry the request itself while Notification is down | Accept |

### Values to set before their wave

These do not affect the contracts: invitation lifetime, ringing time, how long an
unfinished upload reserves space, who receives event reminders, whether an expense
that includes a former member can be edited, what happens when an event should start a
call but its creator has left, and how long a closed group's data is kept.

## Traceability matrix

### Identity

| Requirement | Methods and events | Status | Open |
| --- | --- | --- | --- |
| FR-01, OPEN-02: register with a verified contact, birth date and organization invitation | `RegisterAccount`, `GetRegistrationRules` | Covered |  |
| FR-01: sign in, current account state, sign out everywhere | `ResolvePrincipal`, `RevokeMySessions` | Covered |  |
| FR-01: profile | `GetMyAccount`, `UpdateMyProfile`, `BatchGetProfiles` | Covered |  |
| OPEN-02: verify email or phone | `StartContactVerification`, `ConfirmContactVerification`, `GetDeliveryContacts` | Covered |  |
| OPEN-01: 18+, without revealing age | `CheckEligibility` | Covered |  |
| FR-01, OPEN-07: organizations and roles | `CreateOrganization`, `ListOrganizations`, `GetOrganization`, `UpdateOrganization`, `ListOrganizationMembers`, `SetOrganizationMemberRole`, `RemoveOrganizationMember`, `LeaveOrganization` | Covered |  |
| Invite to an organization; list and withdraw; accept or decline with an existing account | `CreateOrganizationInvitation`, `ListOrganizationInvitations`, `RevokeOrganizationInvitation`, `ListMyOrganizationInvitations`, `AcceptOrganizationInvitation`, `DeclineOrganizationInvitation` | Covered |  |
| OPEN-09: delete account, erase personal data within 30 days | `DeleteMyAccount`, `AccountDeleted`, `AccountDataErased` | Covered | OPEN-16 for restores |
| FR-08: manage and suspend accounts, audited | `AdminListAccounts`, `AdminGetAccount`, `SuspendAccount`, `ReinstateAccount`, `AuditRecorded` | Covered |  |

### Group

| Requirement | Methods and events | Status | Open |
| --- | --- | --- | --- |
| FR-02, OPEN-04: create, view and edit a group; pending, active, restricted | `CreateGroup`, `ListMyGroups`, `GetGroup`, `UpdateGroup` | Covered |  |
| FR-02: invite by link, email or phone; list; withdraw | `CreateInvitation`, `ListGroupInvitations`, `RevokeInvitation` | Covered |  |
| FR-02: preview, accept, decline | `ListMyInvitations`, `ResolveInvitation`, `AcceptInvitation`, `DeclineInvitation` | Covered |  |
| FR-02, OPEN-04: list, remove, leave, transfer ownership | `ListMembers`, `RemoveMember`, `LeaveGroup`, `TransferOwnership` | Covered |  |
| OPEN-04: close a group | `CloseGroup` | Covered |  |
| NFR-04, OPEN-06: decide every action with current rules | `Authorize` | Partial | D1 |
| FR-08, OPEN-03, OPEN-07: scoped, versioned, audited rules | `GetEffectiveRules`, `GetActiveRules`, `ListRuleRevisions`, `CreateRuleRevision`, `RulesChanged` | Covered |  |
| FR-08: manage and suspend groups | `AdminListGroups`, `AdminGetGroup`, `SuspendGroup`, `ReinstateGroup` | Covered |  |
| FR-08, OPEN-09: reports | `CreateReport`, `ListReports`, `GetReport`, `StartReportReview`, `ResolveReport` | Covered |  |
| Audit log across services | `ListAuditEntries`, `AuditRecorded` | Covered |  |

### Expense

| Requirement | Methods and events | Status | Open |
| --- | --- | --- | --- |
| FR-05: equal, exact and percentage expenses; correct; void | `CreateExpense`, `ListExpenses`, `GetExpense`, `UpdateExpense`, `VoidExpense` | Covered | Who may change one: D1 |
| FR-05: balances and simplified debts | `GetBalances`, `GetSimplifiedDebts` | Covered |  |
| FR-05, OPEN-09: settlement confirmed by the other participant | `ProposeSettlement`, `ListSettlements`, `ConfirmSettlement`, `RejectSettlement`, `CancelSettlement` | Covered |  |
| OPEN-09: a former member sees only their own obligations | `GetMyObligations` | Covered |  |

### Location

| Requirement | Methods and events | Status | Open |
| --- | --- | --- | --- |
| FR-03, OPEN-08: share for 15 minutes, 1 hour or 4 hours, with consent; see own sharing; stop | `StartSharing`, `ListMySharing`, `StopSharing` | Covered |  |
| FR-03, ADR-004: send and view the latest position | `PublishPosition`, `GetLiveLocations`, `WatchLiveLocations` | Covered |  |
| FR-03: pins for 24 hours | `CreatePin`, `ListPins`, `DeletePin` | Covered |  |
| OPEN-06: end sharing within 5 seconds | `RevokeSharing`, `RulesChanged` | Covered |  |

### Media

| Requirement | Methods and events | Status | Open |
| --- | --- | --- | --- |
| FR-04: upload with size, type and space checks; cancel | `CreateUpload`, `CompleteUpload`, `AbortUpload` | Covered |  |
| FR-04, OPEN-06: album, thumbnails, 60-second download links, delete | `ListPhotos`, `GetPhoto`, `CreateDownloadUrl`, `DeletePhoto` | Covered |  |
| FR-04: space used | `GetStorageUsage` | Covered |  |
| OPEN-09: view or delete only the reported photo, audited | `ViewReportedPhoto`, `DeleteReportedPhoto`, `AuthorizeReportedPhoto`, `AuditRecorded` | Covered |  |

### Call

| Requirement | Methods and events | Status | Open |
| --- | --- | --- | --- |
| FR-06: ring, join, decline, leave, end, mute | `StartCall`, `ListCalls`, `GetCall`, `JoinCall`, `DeclineCall`, `LeaveCall`, `EndCall`, `SetMediaState` | Covered |  |
| FR-07: call started by an event, media off | `StartEventCall` | Covered |  |
| ADR-005: signed LiveKit webhook | `HandleProviderEvent` | Covered | Its public route is written by hand in the gateway (CU-100 onwards) |
| OPEN-05, OPEN-06: lower limits and removals reach active calls | `RevokeParticipants`, `RulesChanged` | Covered |  |

### Event

| Requirement | Methods and events | Status | Open |
| --- | --- | --- | --- |
| FR-07: create, list, view, change, cancel; time zone, place, reminders | `CreateEvent`, `ListEvents`, `GetEvent`, `UpdateEvent`, `CancelEvent` | Covered |  |
| FR-07: answer yes, no or maybe | `SetRsvp`, `ListRsvps` | Covered |  |
| FR-07: call or notify, at the start or on request; audio or video | `CallOrNotify`, `StartEventCall`, `SendNotification` | Covered |  |

### Notification

| Requirement | Methods and events | Status | Open |
| --- | --- | --- | --- |
| FR-02, FR-06, FR-07: deliver invitations, ringing and reminders once | `SendNotification`, `SendDirectMessage` | Covered |  |
| In-app list and live updates | `ListNotifications`, `WatchNotifications`, `MarkNotificationRead`, `MarkAllNotificationsRead` | Covered |  |
| Preferences and devices | `GetPreferences`, `UpdatePreferences`, `RegisterDevice`, `UnregisterDevice` | Covered |  |

### Methods used by several requirements

`Authorize` decides every group action. `ResolvePrincipal` checks the account on every
request. `CheckEligibility` gives Group the trusted age answer, account status, roles and
region.

## Review by concern

| Concern | How the contracts handle it | Status |
| --- | --- | --- |
| Authorization | mTLS, then a caller list per service and per method. Group decides group actions with current rules. Administrator roles come from Identity, never from the client | Partial: D1, D11 |
| Lifecycle | Create, change and end operations exist for every item, including organization membership | Covered |
| Expiry | Server-set expiry on invitations, sharing, pins, upload and download links, call tokens, call end time and notifications | Covered |
| Revocation within 5 seconds | `RevokeSharing` and `RevokeParticipants` after a removal, suspension, deletion or group change. `RulesChanged` after a rule change. Location and Call recheck active sessions, and the gateway rechecks open WebSockets, at least every 5 seconds | Covered |
| Idempotency | `Idempotency-Key` on every write; `sequence` for positions; `trigger_id` for event calls; `deduplication_id` for notifications; `event_id` for events; version checks on edits | Covered, see D11 |
| Moderation | Reports, group and account suspension, and access to one reported photo, with audit | Covered |
| Privacy | Birth date enters once and is never returned. No contact details, coordinates or tokens in events. Region is shown to administrators only. Media access is by report ID only. Deletion is confirmed by every service | Covered |
| Failure | Group or Identity down: new protected actions are refused. Stop sharing, leave a call and sign out still work. Events wait in the outbox. A photo is not shown unless its audit event is stored | Covered |
| Communication between services | Every internal method names its callers. A test proves that the lists equal the approved allowlists. Each service has its own broker user | Covered |

## What changed

**After the approval of D2 to D10 and D12**

1. New methods: `ListOrganizationInvitations`, `RevokeOrganizationInvitation`, `LeaveOrganization`, `StartReportReview`.
2. Report category and the `REVIEWING` status.
3. `AuthorizeReportedPhoto` now covers platform administrators for independent groups.
4. Errors `GROUP_HAS_MEMBERS` and `REGION_UNKNOWN`.
5. The event library, the `outbox` and `inbox` tables in all eight databases, and one RabbitMQ user per service.

I chose these details myself. Please check them:

- "Restrict membership" means removing somebody from the organization. There is no temporary restriction.
- Removing an organization member is audited (`ORGANIZATION_MEMBER_REMOVED`), without a reason text.
- The last administrator may leave an organization. A platform administrator can appoint another.
- Pending invitations show a masked address, such as `a***@example.com`.
- A group's region is returned to administrators only, because it can reveal the creator's region.
- `BatchGetProfiles` returns names and avatars for any account ID the caller already knows.
- The periodic recheck of active calls (PDF p. 26) also applies to location sharing, and runs at least every 5 seconds. Otherwise a broker outage could delay a rule change beyond the limit.

**In the first review, approved by you**

1. `ListMyOrganizationInvitations`, `AcceptOrganizationInvitation`, `DeclineOrganizationInvitation`.
2. `AccountDeleted` and `AccountDataErased`, with the rules in [domain events](domain-events.md).
3. `AuditRecorded`; `AuditEntry` now names the operation, service and report.
4. `call_kind` on events, with audio as the default; `join_with_media_off` for event calls.
5. `ViewReportedPhoto`, `DeleteReportedPhoto` and the internal `AuthorizeReportedPhoto`.

**Already required by the documents, but missing from the contracts**

These were not in your list. Please check them.

1. A client could choose its group's region, and so its rules. The rules require trusted
   data, so `region` is gone from `CreateGroupRequest` and Identity supplies it.
2. Group could not tell who is a platform administrator. `CheckEligibility` now says so.
3. "Internal, X only" was a comment. The server now refuses any other caller (PDF p. 13).
4. `CallOrNotify`: an authorized user can trigger an event's call or notification (PDF
   pp. 11 and 27, FR-07).
5. `RulesChanged`: a lowered call limit or duration had no way to reach active calls (PDF p. 17).
6. `group_id` on notifications, so that former members are skipped (PDF p. 6).
7. Position updates return 202, because they are queued and not yet stored (PDF p. 21).
