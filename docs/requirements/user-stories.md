# User stories

What people can do with CircleUp, and how far each story is built. State: 26 December 2026, release commit `5071603`.
The rules behind the stories are in the [requirements](baseline-v2.md) and the [business rules](business-rules-v1.md).

## How to read the status

| Word | Meaning |
| --- | --- |
| **Built** | The code is in the release, on every client the story needs, and its automated tests pass in CI |
| **Partly built** | Something the story needs is missing. The last column says what |
| **Not built** | Nobody can do this in the release |

**"Built" does not mean accepted.** The acceptance tests T-01 to T-11 are all **NOT RUN**. The automated tests of web and admin use stand-ins for the services, sign-in and LiveKit.
What was tried by hand is under [Tried by a person](#tried-by-a-person).

Clients: **W** = web app, **P** = Android app, **A** = admin portal. There is no iPhone version.

## Summary

| Area | Stories | Built | Partly built | Not built |
| --- | --- | --- | --- | --- |
| [Account and profile](#account-and-profile) | 6 | 2 | 4 | 0 |
| [Groups](#groups) | 6 | 5 | 1 | 0 |
| [Location](#location) | 4 | 4 | 0 | 0 |
| [Photos](#photos) | 3 | 3 | 0 | 0 |
| [Expenses](#expenses) | 4 | 4 | 0 | 0 |
| [Calls](#calls) | 3 | 3 | 0 | 0 |
| [Events](#events) | 4 | 4 | 0 | 0 |
| [Notices and safety](#notices-and-safety) | 2 | 1 | 1 | 0 |
| [Administration](#administration) | 6 | 5 | 1 | 0 |
| [Chat, pictures and online status](#chat-pictures-and-online-status) | 3 | 3 | 0 | 0 |
| **Total** | **41** | **34** | **7** | **0** |

## Account and profile

Requirements: FR-01, T-01

### US-01

As an invited person, I want to register and sign in, so that I can use CircleUp.

- Registration needs an organization's invitation and a declared age of 18 or more, checked on the server.
- The same account works on the web and the phone.

**Built.** Available on: W, P. The age is declared, not verified.\
Tests: Identity `test_accounts.py`, `test_tokens.py`; web `onboarding.spec.ts`, `sign-in.spec.ts`; mobile `registration.test.ts`, `oidc.test.ts`

### US-02

As a member, I want to sign out, so that nobody else can use my session.

- The session on this device ends at once.
- The refresh token is then revoked at Cognito.

**Partly built.** Available on: W, P. The revocation failed once at the real Cognito and has not been shown to work since (WEB-2).\
Tests: Web `revocation.test.ts`; mobile `session.test.ts`

### US-03

As a member, I want to change my name, so that others recognise me.

- The new name appears in my groups.

**Built.** Available on: W, P. Phone: CU-202. **By hand: NOT RUN.**\
Tests: Identity [`test_accounts.py`](../../services/identity-svc/tests/test_accounts.py); web [`onboarding.spec.ts`](../../apps/web/tests/e2e/onboarding.spec.ts); mobile [`profile.test.ts`](../../apps/mobile/tests/profile.test.ts)

### US-04

As a member, I want to verify my email address or phone number, so that invitations reach me.

- I can ask for a code, valid for 10 minutes, and for a new one after a minute.
- Only a verified address counts.
- The page does not say that a code has arrived, because it cannot know.

**Partly built.** Available on: W, P. No code is delivered until a mail account is set up, and none by SMS. An added address cannot be removed. CU-203. **By hand: NOT RUN.**\
Tests: Identity [`test_accounts.py`](../../services/identity-svc/tests/test_accounts.py); web [`onboarding.spec.ts`](../../apps/web/tests/e2e/onboarding.spec.ts), [`contact.test.ts`](../../apps/web/tests/unit/contact.test.ts); mobile [`profile.test.ts`](../../apps/mobile/tests/profile.test.ts), [`contact.test.ts`](../../apps/mobile/tests/contact.test.ts)

### US-05

As a member, I want to sign out on all devices, so that a lost phone is no risk.

- It asks first, and stops sharing my location from this device.
- Every session of the account ends, this one too.

**Partly built.** Available on: W, P. Another phone may still ring for calls until CircleUp is opened on it. CU-205. **By hand: NOT RUN.**\
Tests: Identity [`test_accounts.py`](../../services/identity-svc/tests/test_accounts.py); web [`sign-out-everywhere.spec.ts`](../../apps/web/tests/e2e/sign-out-everywhere.spec.ts), [`live-location.spec.ts`](../../apps/web/tests/e2e/live-location.spec.ts); mobile [`sign-out-everywhere.test.ts`](../../apps/mobile/tests/sign-out-everywhere.test.ts)

### US-06

As a member, I want to delete my account, so that my personal data is erased.

- Access ends at once.
- Personal data is erased within 30 days. Debts stay, without the name.
- Groups I own pass to another member, or close.

**Partly built.** Available on: W, P. The sign-in at Cognito must still be deleted by hand. Tried twice with all eight services on a separate stack. On a phone: **NOT RUN.**\
Tests: Identity [`test_deletion.py`](../../services/identity-svc/tests/test_deletion.py); all services [`run.mjs`](../../tests/e2e/deletion/run.mjs); web [`delete-account.spec.ts`](../../apps/web/tests/e2e/delete-account.spec.ts); mobile [`deletion.test.ts`](../../apps/mobile/tests/deletion.test.ts)

## Groups

Requirements: FR-02, T-02

### US-07

As a member, I want to create a group, so that my circle has one place.

- I become the owner.
- The group becomes active with 2 members and holds at most 20 by default.

**Built.** Available on: W, P.\
Tests: Group `test_create.py`; web `groups.spec.ts`; mobile `groups.test.ts`

### US-08

As a group owner, I want to invite people by link, email or phone number, so that they can join.

- Only the owner can invite.
- A link works once, for 7 days, and can be withdrawn.
- The answer does not reveal whether an address has an account.

**Partly built.** Available on: W, P. Links work. Email and SMS are not sent: the person sees the invitation in CircleUp.\
Tests: Group `test_invitations.py`, `test_addressed_invitations.py`, `test_manage_invitations.py`; web `invitations.spec.ts`

### US-09

As an invited person, I want to accept or decline, so that I decide where I belong.

- Age and group size are checked again at that moment.
- Two people cannot take the last place.

**Built.** Available on: W, P.\
Tests: Group `test_invitations.py`, `test_membership_races.py`; web `invitations.spec.ts`

### US-10

As a group owner, I want to change the name, description and look of my group, so that it is easy to recognise.

- Only the owner can change it.
- The change appears on web and phone.

**Built.** Available on: W, P. For a photo and a banner see US-40.\
Tests: Group `test_update_group.py`; web `group-settings.spec.ts`; mobile `group-settings.test.ts`

### US-11

As a group owner, I want to remove a member or hand over the group, so that it stays in good hands.

- Only the owner can do this.
- The removed person loses live access within 5 seconds.

**Built.** Available on: W, P.\
Tests: Group `test_members.py`, `test_ownership.py`; web `members.spec.ts`

### US-12

As a member, I want to leave a group, so that I am no longer part of it.

- Leaving is never blocked because the group gets too small.
- An owner hands over first. The last member closes the group.
- I still see my own debts.

**Built.** Available on: W, P.\
Tests: Group `test_leaving.py`; web `members.spec.ts`

## Location

Requirements: FR-03, T-03, T-04

### US-13

As a member, I want to share my live location for a limited time, so that others can find me.

- I agree each time, for 15 minutes, 1 hour or 4 hours.
- It is always visible that I am sharing.
- Only members of the group see it.

**Built.** Available on: W, P.\
Tests: Location `test_sharing.py`, `test_consent.py`, `test_ingest.py`; web `live-location.spec.ts`; mobile `location.test.ts`

### US-14

As a member, I want to stop sharing at any time, so that I stay in control.

- The position is hidden at once.
- It is deleted from the live stores within 1 hour.

**Built.** Available on: W, P.\
Tests: Location `test_sharing.py`, `test_worker.py`

### US-15

As a member, I want to see others on a map, so that we can meet.

- The map updates while they move.
- Expired positions disappear.

**Built.** Available on: W, P. The web gets a live stream; the phone asks regularly.\
Tests: Location `test_live.py`; gateway `test_location_stream.py`; web `live-location.spec.ts`

### US-16

As a member, I want to drop a pin, so that everybody knows the place.

- The pin disappears after 24 hours.
- I can remove it earlier.

**Built.** Available on: W, P.\
Tests: Location `test_pins.py`; web `location.spec.ts`

## Photos

Requirements: FR-04, T-05

### US-17

As a member, I want to add photos to a shared album, so that we all have them.

- JPEG, PNG or WebP, at most 10 MB each and 1 GB per group.
- Place and camera details are removed.

**Built.** Available on: W, P.\
Tests: Media `test_uploads.py`, `test_quota.py`, `test_cleaner.py`; web `upload.spec.ts`; mobile `photos-upload.test.ts`

### US-18

As a member, I want to view and download photos, so that I can keep them.

- Small pictures load first.
- A download link works for at most 60 seconds.

**Built.** Available on: W, P.\
Tests: Media `test_album.py`; web `photos.spec.ts`; mobile `photos-album.test.ts`

### US-19

As a member, I want to delete my photo, so that it is no longer shared.

- I confirm first.
- The owner can delete any photo of the group, and this is recorded.

**Built.** Available on: W, P. Copies that somebody downloaded stay.\
Tests: Media `test_album.py`; web `photos.spec.ts`; mobile `photos-album.test.ts`

## Expenses

Requirements: FR-05, T-06

### US-20

As a member, I want to add an expense and split it, so that everybody pays their share.

- Equal, by exact amounts or by percentage.
- The shares add up exactly, to the smallest unit.
- Each person's share is shown while I type, equally or by percentage, as it will be saved.
- Sending it twice counts once.

**Built.** Available on: W, P. The shares while typing on the phone: CU-204, by hand **NOT RUN.**\
Tests: Expense [`test_expenses.py`](../../services/expense-svc/tests/test_expenses.py), [`test_money.py`](../../services/expense-svc/tests/test_money.py); web [`expenses.spec.ts`](../../apps/web/tests/e2e/expenses.spec.ts), [`money.test.ts`](../../apps/web/tests/unit/money.test.ts); mobile [`expenses-draft.test.ts`](../../apps/mobile/tests/expenses-draft.test.ts), [`money.test.ts`](../../apps/mobile/tests/money.test.ts)

### US-21

As the person who added an expense, I want to correct or remove it, so that mistakes do not last.

- Nobody else can change it.
- The balances follow.

**Built.** Available on: W, P.\
Tests: Expense `test_expenses.py`, `test_ledger.py`; web `expenses.spec.ts`

### US-22

As a member, I want to see who owes whom, so that we can settle up.

- Balances of a group always add up to zero.
- A suggestion shows how fewer payments would do.

**Built.** Available on: W, P. The shorter list is only a suggestion.\
Tests: Expense `test_ledger.py`; mobile `expenses-debts.test.ts`

### US-23

As a member, I want to record a payment, so that the debt goes away.

- The other person confirms or rejects it.
- CircleUp moves no money.

**Built.** Available on: W, P.\
Tests: Expense `test_settlements.py`; web `expenses.spec.ts`

## Calls

Requirements: FR-06, T-07

### US-24

As a member, I want to start or join an audio or video call, so that we can talk.

- Up to 8 people, for at most 1 hour.
- I can mute, switch the camera off and leave.

**Built.** Available on: W, P. Failed on mobile data alone, 2 of 2 attempts. A call of 3 minutes and one with 8 people were not tried.\
Tests: Call `test_calls.py`, `test_lifecycle.py`; web `calls.spec.ts`; mobile `calls.test.ts`

### US-25

As a member, I want my phone to ring, so that I do not miss a call.

- It rings also when the app is closed or the phone is locked.
- I can answer or decline.

**Built.** Available on: W, P. The web rings only while the page is open.\
Tests: Call `test_ringing.py`; Notification `test_fcm.py`; mobile `incoming.test.ts`; web `incoming-call.spec.ts`

### US-26

As the person who started a call, I want to end it for everybody, so that it does not go on.

- It asks first. Everybody is out at once, and it stops ringing.
- The owner of the group can do the same, and this is recorded. Nobody else can.

**Built.** Available on: W, P. Phone: CU-200. **By hand: NOT RUN.**\
Tests: Call [`test_lifecycle.py`](../../services/call-svc/tests/test_lifecycle.py); web [`calls.spec.ts`](../../apps/web/tests/e2e/calls.spec.ts); mobile [`end-call.test.ts`](../../apps/mobile/tests/end-call.test.ts)

## Events

Requirements: FR-07, T-08

### US-27

As a member, I want to plan an event with time and place, so that everybody knows about it.

- I can change or cancel it.
- The people concerned are told.

**Built.** Available on: W, P.\
Tests: Event `test_events.py`, `test_changes.py`; web `events.spec.ts`; mobile `events-draft.test.ts`

### US-28

As a member, I want to answer yes, no or maybe, so that others can plan.

- I can change my answer.
- Everybody sees the answers.

**Built.** Available on: W, P.\
Tests: Event `test_rsvp.py`; web `events.spec.ts`

### US-29

As a member, I want a reminder before an event, so that I am on time.

- It comes once, in the app and on the phone.
- A cancelled event sends none.

**Built.** Available on: W, P. No recorded try with a real reminder on a phone.\
Tests: Event `test_reminders.py`; Notification `test_fcm.py`

### US-30

As the planner, I want to call or notify the group from the event, so that we start together.

- One action, and it happens once.

**Built.** Available on: W, P.\
Tests: Event `test_events.py`, `test_with_group.py`; web `events.spec.ts`

## Notices and safety

Requirements: FR-02, FR-06 to FR-08

### US-31

As a member, I want to choose which notices I get, so that I am not disturbed.

- I can switch off everything, or one kind. It counts for all my phones.
- Without "Incoming calls" the phone rings only while CircleUp is open.

**Partly built.** Available on: W, P. Only five kinds have a switch: incoming call, group invitation, event changed, event reminder, event started. The services send no others to phones. Notices cannot be marked as read. CU-206. **By hand: NOT RUN.**\
Tests: Notification [`test_delivery.py`](../../services/notification-svc/tests/test_delivery.py); web [`notifications.spec.ts`](../../apps/web/tests/e2e/notifications.spec.ts); mobile [`notifications.test.ts`](../../apps/mobile/tests/notifications.test.ts)

### US-32

As a member, I want to report a person, group, photo or event, so that somebody looks into it.

- I choose a reason, and can add what happened.
- The report goes to the administrators in charge. They see who sent it, the group does not.

**Built.** Available on: W, P. Phone: CU-201. **By hand: NOT RUN.**\
Tests: Group [`test_reports.py`](../../services/group-svc/tests/test_reports.py); web [`reports.spec.ts`](../../apps/web/tests/e2e/reports.spec.ts); mobile [`report.test.ts`](../../apps/mobile/tests/report.test.ts)

## Administration

Requirements: FR-08, T-09

### US-33

As a platform administrator, I want to set rules for everybody, a region or an organization, so that limits change without a new release.

- The strictest rule wins.
- A reason is needed, and the history stays.
- Affected calls and sharing end within 5 seconds.

**Built.** Available on: A.\
Tests: Group `test_rule_publishing.py`, `test_rule_scopes.py`, `test_effective_rules.py`; admin `rules.spec.ts`

### US-34

As a platform administrator, I want to suspend and reinstate accounts and groups, so that I can stop abuse.

- A reason is needed.
- Access ends within 5 seconds.

**Built.** Available on: A.\
Tests: Identity `test_suspension.py`; Group `test_moderation.py`; admin `accounts.spec.ts`

### US-35

As an administrator, I want to handle reports, so that members are safe.

- I see only reports in my charge.
- I can view or delete only the reported photo, only while the report is open.
- Every view is recorded.

**Built.** Available on: A.\
Tests: Group `test_reports.py`, `test_moderation.py`; admin `reports.spec.ts`

### US-36

As an organization administrator, I want to invite people and manage roles, so that my organization can use CircleUp.

- I manage only my own organization.
- The last administrator cannot step down.

**Partly built.** Available on: A. Invitations are not delivered, there is no email or SMS provider.\
Tests: Identity `test_organizations.py`; admin `organizations.spec.ts`

### US-37

As an administrator, I want to see who did what, so that actions can be checked.

- Entries cannot be changed in the portal.
- I see only my own scope.

**Built.** Available on: A.\
Tests: Group `test_moderation.py`; admin `history.spec.ts`, `audit.test.ts`

### US-38

As a person who already has an account, I want to join or leave a further organization, so that my work and private groups fit.

- I see my organizations, and can accept or decline an invitation.
- The rules of that organization apply.
- When I leave, my account and my groups stay. The only administrator cannot leave.

**Built.** Available on: W, P. An invitation appears only if the invited address is verified on the account. CU-207. **By hand: NOT RUN.**\
Tests: Identity [`test_organizations.py`](../../services/identity-svc/tests/test_organizations.py); web [`organizations.spec.ts`](../../apps/web/tests/e2e/organizations.spec.ts); mobile [`organizations.test.ts`](../../apps/mobile/tests/organizations.test.ts)

## Chat, pictures and online status

CU-195

### US-39

As a member, I want to write to my group, so that we can plan without another app.

- Messages appear for the others within a few seconds, without loading the page again.
- A message that could not be sent stays, and sending it again does not make a second one.
- I can delete my own messages. Whoever left the group can no longer read them.

**Built.** Available on: W, P.\
Tests: Group `test_chat.py`; web `chat.spec.ts`, `chat.test.ts`; mobile `chat.test.ts`. **Not tried with the real services yet.**

### US-40

As the owner, I want to give the group a photo and a banner, so that everybody recognizes it.

- Both are photos of the group's album. If the photo is deleted, the initials stand there again.

**Built.** Available on: W, P.\
Tests: Group `test_chat.py`; web `chat.spec.ts`. **Not tried with the real services yet.**

### US-41

As a member, I want to see who is online, so that I know when a call makes sense.

- The list of members says "Online now", or when somebody was seen last.

**Built.** Available on: W, P.\
Tests: Group `test_chat.py`; web `chat.spec.ts`; mobile `chat.test.ts`. **Not tried with the real services yet.**

## Not in this version

- **An iPhone app**, and an app in a store.
- **In the chat:** unread counts, notifications, editing, and cards for photos, expenses, events and pins.

## Tried by a person

On 26 December 2026, with the real services on one laptop and one Android phone ([result](../demo/result-26-december.md)):

| Stories | Result |
| --- | --- |
| US-10 | PASS: a colour changed on the web appeared on the phone |
| US-13, US-14, US-16 | PASS |
| US-17 | PASS: 2 photos added |
| US-20 | PASS: 1 expense added |
| US-23 | PARTIAL: a payment was recorded, but not confirmed by the other person |
| US-24 | PARTIAL: calls of up to 25 seconds. 3 minutes: NOT RUN |
| US-27, US-28 | PASS: 1 event, 2 answers |
| US-08, US-09 and US-10 from the phone | NOT RUN |
| US-33 to US-37, admin portal | NOT RUN |
| CU-200 to CU-207: US-03, US-04, US-05, US-26, US-31, US-32, US-38, and the shares while typing in US-20 | NOT RUN: [checklist](../demo/checklist-account-functions.md) |

Pranesh gave the phone result as one answer for the whole checklist, not per step. A story that is not listed has no recorded try.
The other known problems are in the [known limits](known-limits.md).
