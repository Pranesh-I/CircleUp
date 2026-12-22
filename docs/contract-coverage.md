# Contract coverage report (CU-016, CU-017)

Status: **waiting for approval by Pranesh.** The contracts are not frozen until then.

This report compares the contracts in `proto/` with the
[requirements](requirements/baseline-v2.md), [business rules](requirements/business-rules-v1.md),
[ADRs](adr/README.md), all 40 pages of `CircleUp_Architecture_V2_Detailed.pdf` ("PDF"), and
OPEN-17 to OPEN-20. Where the PDF and the approved business rules differ, the business
rules win.

- **Covered:** the contract can express everything the documents ask for.
- **Partial:** part of it depends on a decision below (D1 to D12).
- **Missing:** nothing expresses it.

Covered does not mean built. Every method still returns `UNIMPLEMENTED`, no event is
sent yet, and T-01 to T-11 are NOT RUN.

## Result

| Service | Covered | Partial | Missing |
| --- | --- | --- | --- |
| Identity | 4 | 5 | 0 |
| Group | 6 | 4 | 0 |
| Expense | 3 | 1 | 0 |
| Location | 3 | 1 | 0 |
| Media | 2 | 2 | 0 |
| Call | 3 | 1 | 0 |
| Event | 3 | 0 | 0 |
| Notification | 3 | 0 | 0 |
| **Total** | **27** | **14** | **0** |

## Decisions needed

Each has a recommendation. "Contract" says whether accepting it changes `proto/`.

| ID | Question | Recommendation | Contract |
| --- | --- | --- | --- |
| D1 | Who may do what in a group? The documents settle only some of it | The [role table](#proposed-role-table-d1) below | No |
| D2 | May an organization administrator suspend a whole account? It would also lock the person out of other organizations | No. Only platform administrators suspend accounts. Organization administrators remove people from their own organization | No |
| D3 | OPEN-19: which region and rules apply at registration, and to a group without an organization? | A person's region is that of the organization that first invited them. Registration uses the global, region and inviting organization's rules. A group without an organization uses its creator's region. Joining a further organization checks that organization's rules | No |
| D4 | What happens to a deleted person's photos, events and owned groups, and to audit entries about them? | Delete their photos. Keep events without the creator's name. The longest-standing member becomes owner, and a group with nobody else closes. Keep audit entries, which hold only the account ID | No |
| D5 | OPEN-18: which financial records stay, and can debts still be settled after someone leaves or deletes their account? | Keep amounts, currency, dates and a pseudonymous reference while the group exists. Someone who left can still propose, confirm or reject their own settlements. If an account is deleted, its open proposals are cancelled and the debt stays visible. Legal retention stays under OPEN-13 | No |
| D6 | OPEN-18: how are reports handled? | Add the PDF's `REVIEWING` status and a category: harassment, inappropriate content, spam, safety, other. Organization administrators handle reports in their organization, platform administrators all others. Aim for a first look within 24 hours | Yes, 2 additions |
| D7 | OPEN-17: what happens to active sessions when a group falls below its minimum, or a member no longer meets a tightened age range? Who leaves a full call first if two joined at the same moment? | End calls and sharing within 5 seconds in both cases. The member stays on record and may leave. On a tie, remove the higher account ID | No |
| D8 | OPEN-20: what is 1 GB, and do thumbnails count? | 1,000,000,000 bytes, matching the decimal 10 MB file limit. Thumbnails do not count and may appear after the photo | No |
| D9 | May I add a RabbitMQ user per service and shared outbox and inbox code to this PR? Without them each track must write its own, and Group cannot prove who sent an audit event | Yes, before Wave 1 | No, but it changes shared files |
| D10 | Organization invitations: may administrators list and withdraw them, and may members leave an organization? Does leaving affect that organization's groups? | Yes to all three, like group invitations. Leaving does not affect group membership, because an organization only sets a group's rules | Yes, 3 methods |
| D11 | Do you accept the five [differences from the PDF](#differences-from-the-pdf-d11)? | Yes, for V1 | No |
| D12 | May an owner close a group that still has other members? The approved rule mentions only a sole member | No. The owner transfers or removes members first | No |

### Open point on reported photos

You approved access for organization administrators. Two consequences to confirm with D6:

- Nobody can view or delete a reported photo in a group **without** an organization. I
  did not extend access to platform administrators.
- Access ends when the report is resolved or dismissed. I chose this as the narrowest
  reading of "only the specific reported photo".

### Proposed role table (D1)

Rows marked PDF come from the architecture. The rest are proposals.

| Action | Any member | Owner | Creator only |
| --- | --- | --- | --- |
| View the group and its content | Yes | Yes | |
| Edit, close or transfer the group; invite; remove members (PDF) | | Yes | |
| Share location, add a pin, upload a photo, add an expense, start or join a call, create an event, answer an event | Yes | Yes | |
| Delete a pin | | | Yes |
| Delete a photo | | Yes | Yes |
| Change or void an expense | | | Yes |
| End a call for everybody | | Yes | Yes |
| Change, cancel or trigger an event | | Yes | Yes |
| Confirm or reject a settlement | | | The other participant |

Creator means the uploader, or the person who started, added or created the item.

### Values to set before their wave

These do not affect the contracts: invitation lifetime, ringing time, how long an
unfinished upload reserves space, who receives event reminders, whether an expense
that includes a former member can be edited, what happens when an event should start a
call but its creator has left, and how long a closed group's data is kept.

## Traceability matrix

### Identity

| Requirement | Methods and events | Status | Open |
| --- | --- | --- | --- |
| FR-01, OPEN-02: register with a verified contact, birth date and organization invitation | `RegisterAccount`, `GetRegistrationRules` | Partial | D3 |
| FR-01: sign in, current account state, sign out everywhere | `ResolvePrincipal`, `RevokeMySessions` | Covered |  |
| FR-01: profile | `GetMyAccount`, `UpdateMyProfile`, `BatchGetProfiles` | Covered |  |
| OPEN-02: verify email or phone | `StartContactVerification`, `ConfirmContactVerification`, `GetDeliveryContacts` | Covered |  |
| OPEN-01: 18+, without revealing age | `CheckEligibility` | Covered |  |
| FR-01, OPEN-07: organizations and roles | `CreateOrganization`, `ListOrganizations`, `GetOrganization`, `UpdateOrganization`, `ListOrganizationMembers`, `SetOrganizationMemberRole`, `RemoveOrganizationMember` | Partial | D10 (leaving) |
| Invite to an organization; accept or decline with an existing account | `CreateOrganizationInvitation`, `ListMyOrganizationInvitations`, `AcceptOrganizationInvitation`, `DeclineOrganizationInvitation` | Partial | D10 (list and withdraw) |
| OPEN-09: delete account, erase personal data within 30 days | `DeleteMyAccount`, `AccountDeleted`, `AccountDataErased` | Partial | D4, D5; OPEN-16 for restores |
| FR-08: manage and suspend accounts, audited | `AdminListAccounts`, `AdminGetAccount`, `SuspendAccount`, `ReinstateAccount`, `AuditRecorded` | Partial | D2 |

### Group

| Requirement | Methods and events | Status | Open |
| --- | --- | --- | --- |
| FR-02, OPEN-04: create, view and edit a group; pending, active, restricted | `CreateGroup`, `ListMyGroups`, `GetGroup`, `UpdateGroup` | Partial | D3 (group without organization) |
| FR-02: invite by link, email or phone; list; withdraw | `CreateInvitation`, `ListGroupInvitations`, `RevokeInvitation` | Covered |  |
| FR-02: preview, accept, decline | `ListMyInvitations`, `ResolveInvitation`, `AcceptInvitation`, `DeclineInvitation` | Covered |  |
| FR-02, OPEN-04: list, remove, leave, transfer ownership | `ListMembers`, `RemoveMember`, `LeaveGroup`, `TransferOwnership` | Covered |  |
| OPEN-04: close a group | `CloseGroup` | Partial | D12 |
| NFR-04, OPEN-06: decide every action with current rules | `Authorize` | Partial | D1, D7 |
| FR-08, OPEN-03, OPEN-07: scoped, versioned, audited rules | `GetEffectiveRules`, `GetActiveRules`, `ListRuleRevisions`, `CreateRuleRevision`, `RulesChanged` | Covered |  |
| FR-08: manage and suspend groups | `AdminListGroups`, `AdminGetGroup`, `SuspendGroup`, `ReinstateGroup` | Covered |  |
| FR-08, OPEN-09: reports | `CreateReport`, `ListReports`, `GetReport`, `ResolveReport` | Partial | D6 |
| Audit log across services | `ListAuditEntries`, `AuditRecorded` | Covered | Needs D9 to be trustworthy |

### Expense

| Requirement | Methods and events | Status | Open |
| --- | --- | --- | --- |
| FR-05: equal, exact and percentage expenses; correct; void | `CreateExpense`, `ListExpenses`, `GetExpense`, `UpdateExpense`, `VoidExpense` | Covered | Who may change one: D1 |
| FR-05: balances and simplified debts | `GetBalances`, `GetSimplifiedDebts` | Covered |  |
| FR-05, OPEN-09: settlement confirmed by the other participant | `ProposeSettlement`, `ListSettlements`, `ConfirmSettlement`, `RejectSettlement`, `CancelSettlement` | Partial | D5 |
| OPEN-09: a former member sees only their own obligations | `GetMyObligations` | Covered |  |

### Location

| Requirement | Methods and events | Status | Open |
| --- | --- | --- | --- |
| FR-03, OPEN-08: share for 15 minutes, 1 hour or 4 hours, with consent; see own sharing; stop | `StartSharing`, `ListMySharing`, `StopSharing` | Covered |  |
| FR-03, ADR-004: send and view the latest position | `PublishPosition`, `GetLiveLocations`, `WatchLiveLocations` | Covered |  |
| FR-03: pins for 24 hours | `CreatePin`, `ListPins`, `DeletePin` | Covered |  |
| OPEN-06: end sharing within 5 seconds | `RevokeSharing`, `RulesChanged` | Partial | D7 |

### Media

| Requirement | Methods and events | Status | Open |
| --- | --- | --- | --- |
| FR-04: upload with size, type and space checks; cancel | `CreateUpload`, `CompleteUpload`, `AbortUpload` | Covered |  |
| FR-04, OPEN-06: album, thumbnails, 60-second download links, delete | `ListPhotos`, `GetPhoto`, `CreateDownloadUrl`, `DeletePhoto` | Covered |  |
| FR-04: space used | `GetStorageUsage` | Partial | D8 |
| OPEN-09: view or delete only the reported photo, audited | `ViewReportedPhoto`, `DeleteReportedPhoto`, `AuthorizeReportedPhoto`, `AuditRecorded` | Partial | D6 (groups without an organization) |

### Call

| Requirement | Methods and events | Status | Open |
| --- | --- | --- | --- |
| FR-06: ring, join, decline, leave, end, mute | `StartCall`, `ListCalls`, `GetCall`, `JoinCall`, `DeclineCall`, `LeaveCall`, `EndCall`, `SetMediaState` | Covered |  |
| FR-07: call started by an event, media off | `StartEventCall` | Covered |  |
| ADR-005: signed LiveKit webhook | `HandleProviderEvent` | Covered | Its public route is written by hand in the gateway (CU-100 onwards) |
| OPEN-05, OPEN-06: lower limits and removals reach active calls | `RevokeParticipants`, `RulesChanged` | Partial | D7 |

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
| Authorization | mTLS, then a caller list per service, now also a caller list per method. Group decides group actions with current rules. Administrator roles come from Identity, never from the client | Partial: D1, D2, D11 |
| Lifecycle | Create, change and end operations exist for every item. Organization membership has gaps | Partial: D4, D10, D12 |
| Expiry | Server-set expiry on invitations, sharing, pins, upload and download links, call tokens, call end time and notifications | Covered |
| Revocation within 5 seconds | `RevokeSharing` and `RevokeParticipants` after a removal, suspension, deletion or group change. `RulesChanged` after a rule change. The gateway must recheck the account on open WebSockets at least every 5 seconds | Partial: D7 |
| Idempotency | `Idempotency-Key` on every write; `sequence` for positions; `trigger_id` for event calls; `deduplication_id` for notifications; `event_id` for events; version checks on edits | Covered, see D11 |
| Moderation | Reports, group and account suspension, and access to one reported photo, with audit | Partial: D2, D6 |
| Privacy | Birth date enters once and is never returned. No contact details, coordinates or tokens in events. Media access is by report ID only. Deletion is confirmed by every service | Partial: D4, D5 |
| Failure | Group or Identity down: new protected actions are refused. Stop sharing, leave a call and sign out still work. Events wait in the outbox. A photo is not shown unless its audit event is stored | Covered |
| Communication between services | Every internal method names its callers. A test proves that the lists equal the approved allowlists, so no service gained access | Covered |

## What changed in this review

**Approved by you**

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

### Differences from the PDF (D11)

1. The gateway sends the account as call metadata, trusted because of mTLS and the
   caller lists. The PDF proposes a signed token as well.
2. Member removal reaches Location and Call through retried calls, not a
   `group.member_removed` event.
3. Live updates reach the gateway over gRPC streams, not Redis, because the gateway has
   no access to the data network.
4. `Idempotency-Key` is optional. The PDF requires it on repeatable writes.
5. There is no live album update. Clients refresh the photo list.
