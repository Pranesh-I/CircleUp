# Contract coverage report (CU-016, CU-017)

Status: **all decisions D1 to D12 are approved** (D2 to D10 and D12 on 22 December 2026, D1
and D11 with corrections on 23 December 2026). **The contracts are frozen since 23 December
2026**, on Pranesh's instruction. A change to them now needs Pranesh's approval first. Nobody
else has reviewed them (OPEN-14).

This report compares the contracts in `proto/` with the
[requirements](requirements/baseline-v2.md), [business rules](requirements/business-rules-v1.md),
[ADRs](adr/README.md) and all 40 pages of `CircleUp_Architecture_V2_Detailed.pdf` ("PDF").
Where the PDF and the approved business rules differ, the business rules win.

- **Covered:** the contract can express everything the documents ask for.
- **Partial:** part of it depends on an open decision.
- **Missing:** nothing expresses it.

**Covered does not mean built.** It says only that the contract can express the rule. Every
method still returns `UNIMPLEMENTED`, no service sends or receives an event yet, and T-01
to T-11 are NOT RUN. What must be built is listed per task in the
[implementation requirements](requirements/implementation-requirements.md).

## Result

| Service | Covered | Partial | Missing |
| --- | --- | --- | --- |
| Identity | 10 | 0 | 0 |
| Group | 14 | 0 | 0 |
| Expense | 4 | 0 | 0 |
| Location | 4 | 0 | 0 |
| Media | 5 | 0 | 0 |
| Call | 4 | 0 | 0 |
| Event | 4 | 0 | 0 |
| Notification | 3 | 0 | 0 |
| **Total** | **48** | **0** | **0** |

## Decisions

Approved rules are written out in the
[business rules](requirements/business-rules-v1.md#lifecycle-region-moderation-and-storage-open-17-to-open-20).

| ID | Decision | Status |
| --- | --- | --- |
| D1 | The [group role table](#group-role-table-d1), with audit of owner actions and notices about changed events | Approved |
| D2 | Organization administrators remove people from their own organization. Only platform administrators suspend accounts | Approved |
| D3 | Region comes from the first inviting organization, or the creator for an independent group. Unknown region is refused | Approved |
| D4 | After account deletion the longest-standing eligible member becomes owner. If there is none, the group closes. Photos go, events stay without the creator | Approved |
| D5 | Financial records stay with a pseudonymous reference. Former members settle their own debts only | Approved |
| D6 | Report categories and the reviewing status. Reported photos: organization administrators in their organization, platform administrators for independent groups | Approved, in the contract |
| D7 | Calls and sharing end within 5 seconds, enforced by the servers, within a [time budget](requirements/business-rules-v1.md#five-second-revocation-budget) | Approved |
| D8 | 1 GB is 1,000,000,000 bytes, without thumbnails | Approved |
| D9 | RabbitMQ credentials per service, shared outbox and inbox code | Approved, built and tested: [domain events](domain-events.md) |
| D10 | List and withdraw organization invitations; leave an organization | Approved, in the contract |
| D11 | The [differences from the PDF](#differences-from-the-pdf-d11), each with conditions | Approved |
| D12 | A group closes only when the owner is its last member | Approved, in the contract |

## Group role table (D1)

Approved on 23 December 2026. Rows marked PDF come from the architecture, rows marked Rule
from the business rules, rows marked D1 from this decision. "Own" means the person who uploaded, added, started or
created the item.

### While the group is active

| Action | Member | Owner | Source |
| --- | --- | --- | --- |
| View the group, its members, rules and calls | Yes | Yes | PDF |
| Edit the name, description, colour and pictures | No | Yes | D1 |
| Invite; list and withdraw invitations | No | Yes | PDF |
| Remove a member | No | Yes | PDF p. 10, D1 |
| Transfer ownership | No | Yes | PDF |
| Close the group | No | Only as the last member | Rule |
| Leave the group | Yes | After a transfer, or by closing | Rule |
| Report a member, photo or the group | Yes | Yes | D1 |
| Share own location; stop sharing | Own | Own | Rule |
| View shared locations and pins | Yes | Yes | PDF |
| Add a pin | Yes | Yes | D1 |
| Delete a pin | Own | Own | D1 |
| Upload a photo | Yes | Yes | D1 |
| View and download photos | Yes | Yes | PDF |
| Delete a photo | Own | Any. Audited if it is another member's | D1 |
| Add an expense | Yes | Yes | D1 |
| View expenses and balances | Yes | Yes | PDF |
| Change or void an expense | Own | Own | D1 |
| Propose a settlement | Own debts | Own debts | Rule |
| Confirm or reject a settlement | The other participant | The other participant | Rule |
| Cancel a proposed settlement | The proposer | The proposer | D1 |
| Start, join, decline or leave a call; mute oneself | Yes | Yes | D1 |
| End a call for everybody | Own | Any. Audited if another member started it | D1 |
| Create an event | Yes | Yes | D1 |
| View and answer an event | Yes | Yes | PDF |
| Change, cancel or trigger an event | Own | Any. The creator is notified, see below | D1 |
| Write a message to the group | Yes | Yes | Pranesh, 26 December |
| Delete a message | Own | Own | Pranesh, 26 December |
| Ask in a poll; vote | Yes | Yes | Pranesh, 28 December |
| Close a poll; plan its winner as an event | Own | Any | Pranesh, 28 December |
| Create a photo folder | Yes | Yes | Pranesh, 28 December |
| Rename or delete a photo folder | Own | Any | Pranesh, 28 December |
| Move a photo into a folder | Own | Any | Pranesh, 28 December |

### People who are not members

| Person | May do | May not do |
| --- | --- | --- |
| Former member | See their own debts and settlements; propose, confirm, reject and cancel settlements of those debts | Anything else in the group |
| Invited person | See the invitation preview; accept or decline | See members or content |
| Organization administrator, in their organization | See group details; suspend and reinstate a group; handle reports; view or delete a reported photo while its report is open; edit the organization's rules; read its audit log | Read other photos, locations, expenses, calls or events; join without an invitation; suspend an account; act in another organization |
| Platform administrator | See group details; suspend and reinstate any group; suspend accounts; handle reports and reported photos of independent groups; edit global and regional rules; read the audit log | Read other group content; view or delete a reported photo of an organization's group |

Only the owner removes group members. Administrators can suspend the group instead. (The
PDF allowed administrators on page 15 but not on page 10.)

A changed time, place or start action, or a cancellation, notifies the creator and everyone
who answered yes or maybe. A trigger notifies the creator. The person who did it is left out.

An administrator who is also a member has the member's rights as well, never more.

### In other group states

| State | Allowed | Refused |
| --- | --- | --- |
| Pending or restricted (too few members) | View existing content; invite, join, leave and remove; edit and transfer the group; delete photos, pins and own messages; correct or void an expense; settle debts; cancel an event | Share location, add pins, upload photos, add expenses, start or join calls, create, change, trigger or answer events, write messages |
| Suspended by an administrator | Leave; stop sharing; settle own debts; administrators may reinstate it and handle its reports | Everything else, for members and the owner. Calls and sharing end within 5 seconds |
| Closed | See and settle own debts, which closing never cancels | Everything else |

A disabled feature, or a member outside a tightened age range, is refused in the same
way. Stopping sharing, leaving a call and leaving the group always work.

Group decides membership, role, state and rules through `Authorize`. The owning service
then checks "own" against its record, and uses the group status and role that `Authorize` returns.
The role table itself lives in Group's code, not in the contract.

## Differences from the PDF (D11)

All seven are approved, each with a condition. They are recorded as ADR-009 to ADR-015 in the
[decision register](adr/README.md#decisions-added-on-23-december-2026).

| # | PDF | V1 | Condition | What it means for V1 |
| --- | --- | --- | --- | --- |
| 1 | A signed token names the user between services | Account in call metadata, trusted because of mTLS and caller lists | Local development only. Verifiable identity and authorization is a public-launch gate (OPEN-21) | A compromised gateway could act as any user |
| 2 | `group.member_removed` event | Direct, stored and repeated revocation calls, plus a short lease per active session | Refuse when permission cannot be confirmed. Five seconds in total | An outage of Group or Identity ends active calls and sharing after about 3 seconds |
| 3 | Redis Pub/Sub to the gateway | gRPC streams to the gateway | Must pass the 5,000-user load test. Redis Streams, worker and PostgreSQL stay as they are | Capacity is unproven until then |
| 4 | `Idempotency-Key` required on repeatable writes | Required for `CreateExpense` and `ProposeSettlement`, optional elsewhere | Results stored in the same transaction, per account, operation and group. Reuse with a different request is refused | A repeated tap cannot create a second expense or settlement |
| 5 | Live album update | The app refreshes the album | None | Others see a new photo after a refresh |
| 6 | Celery workers and Beat | Shared event consumers; timed jobs in the owning service's database | Durable, retried, resumed after a restart | We maintain this code. Timed jobs are not built yet |
| 7 | Ringing and reminders through RabbitMQ | Direct call to Notification | The caller stores pending work and repeats it until accepted or expired | An outage of Notification delays messages, and expired ones are dropped |

### Values to set before their wave

Decided on 23 December 2026: invitations live 7 days, contact verification codes 10 minutes.

Decided on 24 and 25 December 2026:

- A call rings for 45 seconds. An unused seat is free again after 35 seconds, and a seat is kept for 10 seconds after a lost connection.
- Event reminders go to everybody who answered yes or maybe, and to the creator unless they answered no.
- If the creator has left when an event should start a call, no call starts and the members are notified.
- An expense that includes a former member can be voided, not edited.
- A muted kind of notification still appears in the app's list. Calls are never sent by email or SMS. An account keeps 20 devices.

These are open and do not affect the contracts: how long an unfinished upload reserves space, how long a closed
group's data is kept apart from outstanding debts, and how long idempotency results are kept (the PDF suggests 24 hours).

## Traceability matrix

### Identity

| Requirement | Methods and events | Status | Open |
| --- | --- | --- | --- |
| FR-01, OPEN-02: register with a verified contact, birth date and organization invitation | `RegisterAccount`, `GetRegistrationRules` | Covered |  |
| FR-01: sign in, current account state, sign out everywhere | `ResolvePrincipal`, `RevokeMySessions` | Covered |  |
| FR-01: profile; names only for people in a shared group or for a named purpose | `GetMyAccount`, `UpdateMyProfile`, `BatchGetProfiles`, `AuthorizeProfiles`, `GetProfilesForService`, `GetGroupName` | Covered |  |
| OPEN-02: verify email or phone | `StartContactVerification`, `ConfirmContactVerification`, `GetDeliveryContacts` | Covered |  |
| FR-02: match a group invitation to the caller's verified contacts, without giving Group an address | `GetContactReference`, `GetMyContactReferences` | Covered |  |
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
| Added on 26 December: the group's conversation | `SendChatMessage`, `ListChatMessages`, `DeleteChatMessage` | Covered |  |
| Added on 28 December: unread messages; block a user | `MarkChatRead`, `ListUnreadChats`, `BlockAccount`, `UnblockAccount`, `ListBlockedAccounts` | Covered |  |
| Added on 31 December: replies, reactions, edited messages and photos in the conversation | `SendChatMessage`, `EditChatMessage`, `SetChatReaction` | Covered |  |
| Added on 26 December: who has the app open | `ReportPresence`, `ListMembers` | Covered |  |
| OPEN-04: close a group | `CloseGroup` | Covered |  |
| NFR-04, OPEN-06: decide every action with current rules | `Authorize` | Covered |  |
| OPEN-06, OPEN-17: recheck active sessions in time, for many at once | `AuthorizeSessions`, `CheckEligibilityBatch` | Covered |  |
| FR-08, OPEN-03, OPEN-07: scoped, versioned, audited rules | `GetEffectiveRules`, `GetActiveRules`, `ListRuleRevisions`, `CreateRuleRevision`, `RulesChanged` | Covered |  |
| FR-08: manage and suspend groups | `AdminListGroups`, `AdminGetGroup`, `SuspendGroup`, `ReinstateGroup` | Covered |  |
| FR-08, OPEN-09: reports | `CreateReport`, `ListReports`, `GetReport`, `StartReportReview`, `ResolveReport` | Covered |  |
| Audit log across services | `ListAuditEntries`, `AuditRecorded` | Covered |  |

### Expense

| Requirement | Methods and events | Status | Open |
| --- | --- | --- | --- |
| FR-05: equal, exact and percentage expenses; correct; void | `CreateExpense`, `ListExpenses`, `GetExpense`, `UpdateExpense`, `VoidExpense` | Covered |  |
| FR-05: balances and simplified debts | `GetBalances`, `GetSimplifiedDebts` | Covered |  |
| FR-05, OPEN-09: settlement confirmed by the other participant | `ProposeSettlement`, `ListSettlements`, `ConfirmSettlement`, `RejectSettlement`, `CancelSettlement` | Covered |  |
| OPEN-09: a former member sees only their own obligations | `GetMyObligations` | Covered |  |
| Added on 1 January: remind somebody of a debt | `RemindDebtor`, `SendNotification`, and `next_reminder_time` on a debt | Covered | Once in 24 hours for each debt |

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
| Added on 28 December: folders | `CreateFolder`, `ListFolders`, `RenameFolder`, `DeleteFolder`, `MovePhotos` | Covered |  |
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
| Added on 28 December: polls | `CreatePoll`, `ListPolls`, `VotePoll`, `ClosePoll` | Covered |  |
| FR-07: answer yes, no or maybe | `SetRsvp`, `ListRsvps` | Covered |  |
| Added on 31 December: Circle Day | `GetCircleDay`, `SetJourney`, and the times in `ListPhotos` and `ListExpenses` | Covered | Location keeps the positions. Event only knows who left and who arrived |
| FR-07: call or notify, at the start or on request; audio or video | `CallOrNotify`, `StartEventCall`, `SendNotification` | Covered |  |

### Notification

| Requirement | Methods and events | Status | Open |
| --- | --- | --- | --- |
| Added on 1 January: mute one group | `SetGroupMute`, and `muted_group_ids` in the preferences | Covered | For the account, on all its devices |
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
| Authorization | mTLS, then a caller list per service and per method. Group decides group actions with current rules. Administrator roles come from Identity, never from the client | Covered for V1. OPEN-21 before public launch |
| Lifecycle | Create, change and end operations exist for every item, including organization membership | Covered |
| Expiry | Server-set expiry on invitations, sharing, pins, upload and download links, call tokens, call end time and notifications | Covered |
| Revocation within 5 seconds | `RevokeSharing` and `RevokeParticipants` after a removal, suspension, deletion or group change. `RulesChanged` after a rule change. Every active session also needs a lease, renewed every second in batches. A session that cannot be confirmed ends. The steps add up to 5 seconds | Covered |
| Idempotency | `Idempotency-Key` required for expenses and settlements, accepted on every write; `sequence` for positions; `trigger_id` for event calls; `deduplication_id` for notifications; `event_id` for events; version checks on edits | Covered |
| Moderation | Reports, group and account suspension, and access to one reported photo, with audit | Covered |
| Privacy | Birth date enters once and is never returned. No contact details, coordinates or tokens in events. Region is shown to administrators only. Names are shown only within a shared group or for a named purpose. Media access is by report ID only. Deletion is confirmed by every service | Covered |
| Failure | Group or Identity down: new protected actions are refused. Stop sharing, leave a call and sign out still work. Active calls and sharing end when permission cannot be confirmed for about 3 seconds. Events wait in the outbox. A photo is not shown unless its audit event is stored | Covered |
| Communication between services | Every internal method names its callers. A test proves that the lists equal the approved allowlists. Each service has its own broker user | Covered |

## What changed

**Before Wave 2 (23 December 2026)**

1. New internal `GetContactReference` and `GetMyContactReferences`, for Group only ([contact references](identity.md#contact-references)). `GetDeliveryContacts` stays closed to Group.

**After the approval of D1 and D11 (23 December 2026)**

1. `CreateExpense` and `ProposeSettlement` refuse a missing `Idempotency-Key`, at the gateway and in the service. This part is built and tested. Storing results is CU-051.
2. Audit entries for an owner who deletes another member's photo or ends another member's call. Call may now publish `AuditRecorded`.
3. `LAST_ORGANIZATION_ADMIN`, and a reason and audit entry when a platform administrator appoints an administrator.
4. `BatchGetProfiles` returns only people in a shared group, decided by the new internal `AuthorizeProfiles`.
5. New internal `GetProfilesForService`, so that a former member can see whom they owe and an invited person who invited them. Expense may therefore now call Identity, for this method only.
6. New internal `AuthorizeSessions` and `CheckEligibilityBatch`, so that thousands of sessions can be rechecked every second.
7. The time budget, and the rule that a session without confirmed permission ends.

Details that Pranesh left to Claude on 23 December 2026, kept as follows:

- Material changes to an event are its time, place, start action and cancellation. A new title or description notifies nobody.
- Affected participants are those who answered yes or maybe.
- Removal from an organization does not remove somebody from its groups, because group membership comes from a group invitation.
- The last administrator can still delete their own account. The organization is then recovered by a platform administrator.
- Only administrators can list an organization's members.
- An expense whose creator has left cannot be changed by anybody. The remaining members add a correcting expense.

**After the approval of D2 to D10 and D12**

1. New methods: `ListOrganizationInvitations`, `RevokeOrganizationInvitation`, `LeaveOrganization`, `StartReportReview`.
2. Report category and the `REVIEWING` status.
3. `AuthorizeReportedPhoto` now covers platform administrators for independent groups.
4. Errors `GROUP_HAS_MEMBERS` and `REGION_UNKNOWN`.
5. The event library, the `outbox` and `inbox` tables in all eight databases, and one RabbitMQ user per service.

Details that Pranesh left to Claude on 23 December 2026, kept as follows:

- "Restrict membership" means removing somebody from the organization. There is no temporary restriction.
- Removing an organization member is audited (`ORGANIZATION_MEMBER_REMOVED`), without a reason text.
- Pending invitations show a masked address, such as `a***@example.com`.
- A group's region is returned to administrators only, because it can reveal the creator's region.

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

**Added on 31 December 2026, approved by Pranesh**

These only add. An app from before still works, but shows a photo without words as an empty message.

1. Group: `EditChatMessage`, `SetChatReaction`; `reply_to` and `photo_id` when a message is sent; `quote`, `reactions`, `edit_time` and `photo_id` on chat messages.

**Added on 28 December 2026, approved by Pranesh**

These only add. An app from before still works.

1. Group: `MarkChatRead`, `ListUnreadChats`, `BlockAccount`, `UnblockAccount`, `ListBlockedAccounts`, and `hidden` on chat messages.
2. Event: `CreatePoll`, `ListPolls`, `VotePoll`, `ClosePoll`, and `poll_id` when an event is created.
3. Media: `CreateFolder`, `ListFolders`, `RenameFolder`, `DeleteFolder`, `MovePhotos`, and `folder_id` on photos, uploads and the list of photos.
4. Notification: the kind `CHAT_MESSAGE`.

The compatibility check counts the last one as breaking, because an older client can now receive a kind that it does not know. Clients have to ignore
those, and the web and phone apps from before do. Pranesh approved the exception on 29 December 2026. It names only this value, in
`scripts/contracts/accepted-changes.txt`.

**Added on 29 December 2026, approved by Pranesh**

These only add.

1. Notification: `hide_previews` in the preferences.
2. Group: the internal `GetGroupName`, for Notification only, so that a ringing call can name the group.
3. Identity: Notification may call `GetProfilesForService`, for the name of the person who started a call, and nothing else.

**Added on 1 January 2027, asked for by Pranesh**

These only add, and need no exception in the compatibility check.

1. Expense: `RemindDebtor`, and `next_reminder_time` on a debt.
2. Notification: `SetGroupMute`, and `muted_group_ids` in the preferences. A reminder uses the kind `SETTLEMENT_CHANGED`, which was there but never sent, so
   that older apps know it.
