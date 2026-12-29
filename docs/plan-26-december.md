# CircleUp: demo first, then the redesign, then chat (26 to 28 December)

## Changes of the approval on 26 December (they win over everything below)

1. **Local demo only.** No deployment, AWS or Terraform. Known limit: "runs locally, not deployed".
2. **Chat moves to after the review.** It is hidden, and a group opens on Photos. Section 2a's rule about chat and the chat parts of section 4 no longer apply.
3. **Demo network:** write down how the phone reaches the laptop and what happens with another IP address. A setup without the review room's Wi-Fi. A list of what needs
   internet. Tested with the installed release build before 28 December, with a call of 3 minutes.
4. **Cheap evidence** after the required gaps, without new product code, mostly by the Mac on 27 December after noon: (a) times during the demos: invite and join, location,
   call connection, 10 MB photo, rule change, with number of runs, network and real results, also if they miss the target; (b) a call with 8 participants, simulated ones
   named as such; (c) a small free load test on a separate local stack, never the demo stack, with the number reached and what stopped it, never extrapolated; (d) the timed restore of the fallback as the
   restore drill; (e) one security-test report from existing tests; (f) user stories linked to the tests.
5. **More known limits:** 192 live streams per process; with 1,000 people sharing, the location check ended most sharing in one of three runs; 5,000 users and 500 calls were not reached.
6. **`docs/demo/start-demo.md`:** start everything after a restart, check each service, switch to the fallback. Tested once from a full restart.

**Dropped first if time runs out:** extras, then the admin redesign, then less important phone screens. **Never dropped:** the demo, the required gaps, the fallback.
Every merge and the stack update need Pranesh's yes.

## Context

Pranesh made a full design for phone, web and admin (`Downloads\circleup-handoff.zip`). It has a half oval, nine group colours and some functions that do not
exist yet. The review is on 28 December. The goal: a demo that surely works, then the new look, then chat. This version contains the changes of Pranesh's
two reviews on 26 December. At the end: all 90 features, and the targets and deliverables of the problem statement.

**Decided:** groups need 2 people and are never deleted by themselves. Mac: web and admin. This laptop: phone and server. Building ends at noon on 27 December.

### Text chat: the exact sentences

| File | Sentence |
| --- | --- |
| `Downloads\CircleUp_Architecture_V2_Detailed.pdf`, page 3 | "Out of scope unless the BA adds a requirement: text chat, actual money movement, call recording, screen sharing, AI/ML and unrestricted location history." |
| `docs/requirements/baseline-v2.md`, line 50 | "Explicit exclusions (p. 3): text chat, actual money movement, call recording, screen sharing, AI/ML and unrestricted location history." |
| `docs/requirements/mvp-v1.md`, line 35 | "Excluded: school/minor onboarding, group-specific rule overrides, text chat, real money movement, call recording, screen sharing, AI/ML and unrestricted location history." |

**Correction:** `Problem Statement - New Joinee 2027.docx` does not mention text chat at all. Claude said before that it excludes it, which was wrong. The
exclusion is in the architecture document, and "unless the BA adds a requirement" allows adding it. So Pranesh records chat as an added requirement in both files.

## Schedule

| When | This laptop | Mac | Pranesh |
| --- | --- | --- | --- |
| **26 Dec, now** | Install the finished app. Restart only the notification service (approved). Prepare the two small PRs. Start the next Android build. Set up the admin portal on port 3200. Prepare the demo accounts and the phone checklist | Phone photos (CU-127, 128) | Sleep |
| **26 Dec, morning** | **Full demo on the current version**, record it, fix failures, keep the fallback | Finish photos, then the Report button | Phone in hand for the demo |
| **26 Dec, then** | **Required gap:** invitation link from the phone. Then `UpdateGroup` with colour, then the phone's new look | **Required gaps:** Report button, ringing on every web page, own time zone. Then the web's new look | Merges |
| **26 Dec, 20:00** | **Chat decision** (section 2a). Then **ask Pranesh** about the stack update | Web design, then admin design | Yes or no to the update |
| **27 Dec, until 10:00** | Test the new look and colour on the phone. Basic chat, if it was started | The same on the web | Try it |
| **27 Dec, 10:00** | Extras only if all of the above is tested | | Decide |
| **27 Dec, 12:00** | **Building ends. First release build** | Fixes only | |
| **27 Dec, afternoon** | Demo on the installed release build, fixes, **second release build from 15:30 at the latest**, final demo on it | Fixes only | Final demo |

## 1. Demo first, and the fallback

- **Accounts, prepared before:** at least two registered accounts in the same organization, plus a separate admin account. Claude checks what exists and creates missing
  invitations with the operator command of `docs/identity.md`. Only Pranesh can choose passwords and sign in, so a new account needs a few minutes of Pranesh's time.
- **Checklist:** one page with everything Pranesh must do on the phone, `docs/demo/phone-checklist-26-december.md`.
- **What runs:** the steps of `docs/demo/demo-script.md` and the needed parts of `docs/demo/test-sheet-27-december.md`: create a group, invite, join, location, pin,
  photos, expense and payment, call, event, a report handled by the admin, and an admin rule change that takes effect at once (calls switched off).
- **With:** the web app, the phone app from the next build, and the admin portal **against the real services for the first time**.
- **Record:** `docs/demo/result-26-december.md` with PASS, FAIL or NOT RUN for each step, and the commit, app and image versions. Failures are fixed before any
  design work, and the failed steps run again.
- **Known before we start:** the Report button and the phone's photos come from the Mac. If a part is not there in the morning, that step is NOT RUN, and the fallback is made again later with it.
- **Fallback for 28 December:** Git tag `demo-fallback-26-dec` on the commit of the app; the APK with its checksum outside the repository; all images tagged
  `:demo-fallback`; a database and photo backup that was restored once as a test; one page that says how to go back.

## 2. Two small PRs that unblock both laptops

This laptop makes both. **Each is merged only after Pranesh's yes,** as soon as its checks are green.

1. **Design values:** new `docs/design/tokens-2.css`, made from `tokens.json`. The old `tokens.css` stays until each app has moved, because tests of all three
   apps compare with it.
2. **Contract:** `proto/circleup/group/v1/group.proto`, the gateway's OpenAPI document and the generated code (`scripts/contracts/generate.mjs`, checked by
   `check-compat.mjs`). It only adds, and it holds everything of section 4 at once, so the frozen files are opened only this one time. What is not built answers
   "not available yet".

## 2a. Required gaps, before chat

| Gap | Who | What |
| --- | --- | --- |
| CAL-4 | Mac | The web app rings for an incoming call on every page, with Accept and Decline. Closing a call elsewhere ends the ringing |
| GRP-2, GRP-9 | This laptop | The owner creates an invitation link on the phone and sends it with the phone's share menu. Also right after creating a group |
| ADM-15 | Mac | Report button on the web |
| PHO-1 to 3 | Mac | Photos on the phone |
| MAP-8 | Mac | Times in the viewer's own time zone. Reuse `components/use-time-zone.ts`, change `lib/format.ts:29,36` |

**Rule:** chat starts only when all of them are tested, the phone parts on the real phone. If they are not at 20:00 on 26 December, **chat moves to after the review without
asking**. Then the apps have no chat, and a group opens on Photos.

## 3. The look

**Must have on the phone, in this order:** shared parts (`apps/mobile/src/ui/{theme.ts,parts.tsx,forms.tsx}`, new `oval.tsx` and `bottom-bar.tsx`), Home, the group frame,
the demo screens (create group, invitation, members, map, photos, expenses, events, calls, incoming call), group colour. Then sign-in, Profile, All groups, Settings.
A screen that is not reached keeps its layout and gets only the new colours and fonts.

**Web and admin (Mac):** `feat/redesign-web` with `apps/web/**`, then `feat/redesign-admin` with `apps/admin/**`. First `globals.css` and the shared components, a new
`components/oval.tsx`, then the screens.

**Rules**
- Only the look changes, and all existing tests must pass. No sample data, no button without a function. Light mode only for now.
- **Hidden, because it is not built:** "Add people" in a call, "Send a warning" for reports, choosing single members for a call. None of these is in the apps today.
- Every app takes the minimum group size from the admin rule (`GET /v1/groups/{groupId}/rules`, `groupMinimumSize`). The design's "3 people", "1 day", "deleted" and
  countdown texts are left out. So is the fixed text "Invite at least one person" in `lib/format.ts` of web and phone.
- The Create page has no "Add a photo" and no "Add a banner", because a new group has no album yet. It also names no number, because no group exists yet to ask for its rules.
- Sign-in stays with Cognito. One person records a payment and the other confirms it. Calls ring for the whole group.
- Existing features without a place in the design stay: payments and changing an expense (Expenses), debts of all groups (Profile), links and open invitations
  (Members), changing an event (the event), Organizations and Audit log (admin menu).

## 4. New functions, in the Group service

Files: `services/group-svc/src/group_svc/` (`models.py`, `service.py`, `store.py`, one migration `0010`, new `chat.py`).

| Order | Function | How |
| --- | --- | --- |
| Must have | **Group colour** | `UpdateGroup` is in the contract but was never built. It is built now, with name, description and colour, for the owner only |
| Only after section 2a | **Basic text chat** | Send, list, delete one's own. Members of an active group only, up to 2,000 letters. A message sent twice appears once |
| Only if all is tested by 10:00 on 27 Dec | Chat cards; group photo, banner and rules; online and last seen | In this order |

- **Colour:** one rule everywhere: FNV-1a (32 bits) of the group ID as lower-case text, modulo 9, in the order blue, orange, yellow, green, teal, pink, violet, red,
  lime. The migration saves exactly this for existing groups, and new groups get it too. **The same list of IDs and colours is a test on server, web and phone,**
  so no group changes its colour.
- **Chat asks only for messages after the last one it has,** every 2 seconds, and only while it is open and in front. It stops when it is closed or in the background.
  Deleted messages are reported too. Older ones load when scrolling up.
- **The list of known limits says** that asking every 2 seconds was not tested for 5,000 users.
- **If chat is not ready, it is hidden** and a group opens on Photos. One switch per app does that.
- **Privacy:** no text in logs. Whoever left a group can no longer read its chat.
- **Not in this version:** push messages and unread counts for chat, editing, reporting a message.

## 4a. Known limits, one list for the review

New file `docs/requirements/known-limits.md`. It starts with these and grows with every demo:

- Email and SMS invitations are not delivered, because there is no provider.
- The minimum age is 18 and cannot be set lower.
- Signing up needs an organization's invitation.
- The simplified debts are only a suggestion. People settle their direct debts.
- Chat asks the server every 2 seconds. That was not tested at scale. (Only if chat is in the release.)
- Everything a demo marks FAIL or NOT RUN, with its reason.

## 5. Phone builds

- **The next Android build contains every native part we need:** `react-native-svg` for the oval, the map, location with its notification, camera and photo picker,
  saving photos, date picker, push, calls, and the fonts Baloo 2 and Inter. After it, only JavaScript changes.
- Two kinds are made from it: a development build for daily work, and a release build for the demo. The last full build took 38 minutes.
- **27 December:** first release build at 12:00, the second at 15:30 at the latest. **The final demo runs on the installed release build.** Its version and checksum are recorded.
- If neither works, the fallback APK is used.

## 6. Server update on the evening of 26 December

**Claude asks before doing it.** Proposal: only the Group service and the gateway, with migration `0010`, which only adds.

1. Backup of the database, restored into a separate test database and compared.
2. Try the migration on that copy: same groups and members, and the right colour for each.
3. Update, then check: all services healthy, sign-in, groups, a call, and an old app version still works.
4. **Rollback:** the images `:demo-fallback`. They are tried on the copy with the new columns beforehand, so a rollback does not need the backup.

## What needs a separate yes

**Every merge**, also of the two small PRs. The stack update, and anything that costs money. `main` stays unchanged. Data and backups are kept. Normal merge commits, no Claude co-author line.

## Verification

- Each part: its own tests once, the full check before its PR, green CI.
- Server: a stranger, a former member, a member, the owner, a suspended person; sending twice; asking after the last message; closed groups; the colour list.
- Look: pictures beside the originals at the sizes of `DESIGN.md`; all nine colours, long names, empty lists.
- Phone: locked phone with a full screen, banner over another app, Accept and Decline, a call of at least 3 minutes, sharing with the screen off.
- The full demo runs three times: on the morning of 26 December, on the first release build, and on the final one.

## Risks

- **This laptop has a lot for one day.** The order in sections 3 and 4 is also the order in which things are dropped, from the end.
- **The admin portal has never run with the real services.** That is why it comes first.
- **Email and SMS invitations are not delivered,** because there is no provider. The demo uses a link or the invitation inside the app.

- **The Mac now has five jobs before its redesign.** If they take the whole day, the admin design is dropped first.

---

# All 90 features

**DONE** = works from screen to stored data on every app that needs it. **PARTIAL** = something is missing, or it was only tested with stand-ins or never on the real phone.
**MISSING** = not built. **DEFERRED** = decided not to build before the review. Read from the code on 26 December, at `c2d8bd2`.

Paths: `W/` = `apps/web/src/app/(member)/groups/[groupId]/`, `P/` = `apps/mobile/src/`, `A/` = `apps/admin/src/app/(admin)/`, `S/` = `services/`.
"Phone not tried" means the phone screen is built, but nobody has used it on a phone. "Real test open" means tested only against stand-ins.

## Required by the problem statement

| ID | Feature | State | Evidence | What is missing |
| --- | --- | --- | --- | --- |
| GRP-1 | Create a group | PARTIAL | `create-group-form.tsx:15`, `P/app/groups/new.tsx:23` | Photo and banner. Phone not tried |
| GRP-2 | Invite while creating | PARTIAL | `W/invitations/invite-address.tsx:16` | Inviting comes after creating. No inviting on the phone |
| GRP-8 | See, join or decline an invitation | PARTIAL | `answer-invitation.tsx:22`, `P/groups/answer.tsx` | Group rules. Phone not tried |
| GRP-9 | Invite by link, email, phone; revoke | PARTIAL | `W/invitations/invitation-link.tsx:17,75`, `S/group-svc/…/invitations.py:39` | No email or SMS is sent (no provider). No inviting on the phone |
| GRP-12 | Remove a member | PARTIAL | `W/member-list.tsx:61`, `P/app/groups/[groupId]/members` | Phone not tried |
| GRP-13 | Make somebody the owner | PARTIAL | `W/member-list.tsx:47`, the same phone page | Phone not tried |
| GRP-14 | Leave; the owner hands over first | PARTIAL | `W/leave-group.tsx:27`, `test_leaving.py` | Phone not tried |
| MAP-1 | Real map | PARTIAL | `W/location/map-view.tsx`, `P/location/map-view.tsx` | Phone not tried |
| MAP-2 | Members who share, on the map | PARTIAL | `W/location/places.tsx`, `P/app/groups/[groupId]/map/index.tsx` | Initials instead of photos. Phone not tried |
| MAP-3 | Share 15 min, 1 h, 4 h with consent | PARTIAL | `W/location/share-form.tsx`, `P/app/groups/[groupId]/map/share.tsx`, `test_consent.py` | Phone not tried |
| MAP-4 | Stop at any time, and by itself | PARTIAL | `sharing.tsx`, `P/location/sharing.ts`, `tests/location.test.ts` | Phone not tried |
| MAP-6 | Pin for 24 hours | PARTIAL | `W/location/pin-list.tsx`, `P/app/groups/[groupId]/map/pin.tsx`, `test_pins.py` | Phone not tried |
| PHO-1 | All photos of the group | PARTIAL | `W/photos/page.tsx:29` | Phone page (Mac). Layout like a chat |
| PHO-2 | Upload with progress and limits | PARTIAL | `W/photos/upload-form.tsx:137`, `test_quota.py` | Phone page (Mac) |
| PHO-3 | Small pictures, full view, download | PARTIAL | `W/photos/gallery.tsx:42,89` | Phone page (Mac) |
| EXP-1 | Add an expense | PARTIAL | `W/expenses/expense-form.tsx`, `P/expenses/expense-form.tsx` | Phone not tried |
| EXP-2 | Split equally, by amount, by percent | PARTIAL | `expense-form.tsx:13`, `P/expenses/draft.ts` | Shares do not update while typing. Phone not tried |
| EXP-3 | Shares add up exactly | DONE | `S/expense-svc/…/money.py:26`, `test_money.py:17-55` | Leftover paise go in the order of account IDs |
| EXP-4 | Refuse wrong sums | PARTIAL | `expense-form.tsx:65`, `test_money.py:31,50` | Phone not tried |
| EXP-5 | What each person owes or gets | PARTIAL | `W/expenses/page.tsx:90` | Phone not tried |
| EXP-6 | Fewest payments | PARTIAL | `money.py:49`, `W/expenses/page.tsx:102` | Only a suggestion; direct debts are settled. Phone not tried |
| EXP-7 | Mark as settled | PARTIAL | `debt-list.tsx:71,127`, `test_settlements.py` | The other person has to confirm, as decided. Phone not tried |
| EXP-8 | List of expenses | PARTIAL | `W/expenses/page.tsx`, `P/app/groups/[groupId]/expenses` | Own share in the web list. Phone not tried |
| CAL-1 | Voice and video calls | PARTIAL | `W/calls/start-call.tsx:12`, `test_calls.py` | Choosing single members: hidden, not built |
| CAL-3 | Join, leave, mute, camera | PARTIAL | `W/calls/[callId]/call-room.tsx`, `P/calls/connection.ts` | "Add people": hidden, not built. A measured call of 3 minutes with the phone |
| CAL-4 | Incoming calls on every screen | PARTIAL | `P/calls/ringer.tsx`, `open-call.tsx` | **Required gap:** the web app does not ring. The chosen position |
| CAL-6 | Limits for people and length | DONE | `S/call-svc/…/permissions.py:58`, `models.py:44` | Shown on no screen |
| CAL-7 | Ring while closed or locked | PARTIAL | `modules/incoming-call`, rang on the locked phone on 26 Dec | Full screen and buttons not tried |
| EVT-1 | Create an event | PARTIAL | `W/events/event-form.tsx:38`, `P/events/event-form.tsx` | Phone not tried |
| EVT-2 | Yes, no, maybe; answers of the others | PARTIAL | `W/events/[eventId]/page.tsx:26`, `test_rsvp.py` | Phone not tried |
| EVT-3 | Reminders | PARTIAL | `S/event-svc/…/models.py:33`, `test_reminders.py` | Not yet seen arriving on a phone |
| EVT-4 | Call the group from the event | PARTIAL | `W/events/[eventId]/controls.tsx:40` | Phone not tried |
| EVT-5 | Notify everyone | PARTIAL | `controls.tsx:33` | Not yet seen arriving on a phone |
| ACC-1 | Sign up | PARTIAL | `onboarding.tsx:50`, `P/app/register.tsx:17` | Needs an organization's invitation, as decided. Phone not tried |
| ACC-2 | Refuse a wrong age | PARTIAL | `S/identity-svc/…/registration.py:24` | Phone not tried. Below 18 is never allowed, see ADM-3 |
| ADM-2 | Group size | PARTIAL | `apps/admin/src/lib/rules.ts:42` | Real test open |
| ADM-3 | Age to register | PARTIAL | `rules.ts:38`, `S/identity-svc/…/rules.py:17` | Real test open. The lowest possible age is 18, the design shows 13 |
| ADM-4 | Age to join | PARTIAL | `rules.ts:40`, `test_authorize.py` | Real test open. The same limit of 18 |
| ADM-5 | Photo size and storage | PARTIAL | `rules.ts:44` | Real test open |
| ADM-6 | People in a call, longest call | PARTIAL | `rules.ts:14` | Real test open |
| ADM-8 | Switch features on and off | PARTIAL | `A/rules/edit/page.tsx`, `W/expenses/page.tsx:51` | Real test open. An off feature shows a notice instead of disappearing |
| ADM-9 | Rules per region and organization | PARTIAL | `A/rules/publish.ts:8`, `test_rule_scopes.py:49` | Real test open |
| ADM-10 | Publish at once, check first | PARTIAL | `test_rule_publishing.py:115,154` | Real test open |
| ADM-12 | Users: search, suspend, let back in | PARTIAL | `A/accounts/page.tsx:23`, `test_suspension.py` | Real test open |
| ADM-13 | Groups: search, close, reopen | PARTIAL | `A/groups/page.tsx` | Real test open. Owner and storage are not in the list |
| ADM-14 | Handle reports | PARTIAL | `A/reports/[reportId]/decision.tsx:13` | Real test open. "Send a warning": hidden, not built |
| ADM-15 | Report button for members | MISSING | API `POST /v1/reports`, but no screen uses it | Required gap, Mac |

## Everything else

| ID | Feature | State | Evidence | What is missing |
| --- | --- | --- | --- | --- |
| ACC-3 | Sign in with a code | DEFERRED | `P/auth/oidc.ts` | Cognito's sign-in page stays |
| ACC-4 | Limits for codes | PARTIAL | `S/identity-svc/…/contacts.py:18` | Exists for added addresses. Sign-in is Cognito's |
| ACC-5 | Sign out, with a question on the phone | PARTIAL | `P/app/(tabs)/profile.tsx`, `sign-out-button.tsx` | The question |
| ACC-6 | Change one's name | PARTIAL | `profile/forms.tsx:18` | Phone |
| ACC-7 | Addresses with "Verified" | PARTIAL | `profile/forms.tsx:43,67`, `profile/page.tsx:38` | Phone. No code is delivered (no provider) |
| ACC-8 | Status, organizations, age note | PARTIAL | `profile/page.tsx:14` | Phone |
| ACC-9 | A suspended person is out at once | PARTIAL | `test_suspension.py`, `P/app/(tabs)/index.tsx` | Real test open |
| HOM-1 | Six groups on the oval | MISSING | A plain list: `groups/page.tsx:16` | Redesign |
| HOM-2 | Group pops out under the mouse | MISSING | No code | Redesign, web |
| HOM-3 | Press and hold on the phone | MISSING | No code | Redesign, after the must-haves |
| HOM-4 | All groups with search | PARTIAL | `groups/page.tsx:16`, `P/app/(tabs)/index.tsx` | Banner, description, search |
| HOM-5 | Wallpaper on Home | MISSING | No code | Redesign, saved on the device |
| HOM-6 | Oval with 0 to 5 groups | MISSING | Only a text for none: `P/app/(tabs)/index.tsx` | Redesign |
| SET-1 | Choose a wallpaper | MISSING | No code | Three drawings. Own photo and all devices: later |
| SET-2 | Position of incoming calls | MISSING | No code | Redesign, saved on the device |
| SET-3 | "Try it" | MISSING | No code | With SET-2 |
| SET-4 | Collapse the web menu | MISSING | `navigation.tsx` has no such button | Redesign, web |
| GRP-3 | Invites start a 1-day timer | DEFERRED | Decision of 26 Dec | Not built |
| GRP-4 | Delete a group that stays small | DEFERRED | Decision of 26 Dec | Not built |
| GRP-5 | Never deleted for its size | DONE | `S/group-svc/…/policy.py:75`: size only changes the status | |
| GRP-6 | Join after the first day | DONE | `test_invitations.py`: joining has no such limit | |
| GRP-7 | Waiting page | PARTIAL | `W/invitations/page.tsx:26` | Remind. No countdown, as decided |
| GRP-10 | Group colour | MISSING | No field in `group.proto` | **Must have**, section 4 |
| GRP-11 | Members with online and last seen | PARTIAL | `W/member-list.tsx` | Online and last seen: only after 10:00 on 27 Dec |
| GRP-15 | Group settings | MISSING | `UpdateGroup` is in the contract, but not in `S/group-svc/…/service.py` | Name, description, colour: must have. Pictures and rules: after 10:00 |
| GRP-16 | Delete the group for everybody | DEFERRED | `service.py:387`: only the last member closes it | An approved rule |
| CHT-1 | Messages | MISSING | No code | Basic chat, section 4 |
| CHT-2 | History | MISSING | No code | Basic chat |
| CHT-3 | Plus button | MISSING | No code | After 10:00 on 27 Dec |
| CHT-4 | Cards | MISSING | No code | After 10:00 on 27 Dec |
| CHT-5 | Send again without a copy | MISSING | No code | Basic chat |
| CHT-6 | Unread count and notifications | DEFERRED | No code | After the review |
| PHO-4 | Photos appear in chat and album | MISSING | No code | With the cards |
| EXP-9 | Tell the group about an expense | MISSING | Text exists: `S/notification-svc/…/texts.py:17`. Nothing sends it | Improvement, only if time is left |
| MAP-5 | Say honestly when location is sent | PARTIAL | `W/location/share-form.tsx`, `P/app/groups/[groupId]/map/share.tsx` | Phone not tried |
| MAP-7 | List of pins, show, delete one's own | PARTIAL | `W/location/pin-list.tsx`, `P/app/groups/[groupId]/map/index.tsx` | Phone not tried |
| MAP-8 | Times in one's own time zone | PARTIAL | `P/location/places.ts` (own time), `apps/web/src/lib/format.ts:36` (UTC) | Web |
| CAL-2 | Call history | PARTIAL | `W/calls/page.tsx` | Stacked faces. The phone list was not checked |
| CAL-5 | Answer or decline, others stop ringing | PARTIAL | `test_ringing.py:75`, `P/calls/decline.ts` | Buttons in the notification not tried |
| ADM-1 | Overview with numbers | PARTIAL | `A/start/page.tsx` | Numbers and "Needs you" |
| ADM-7 | Time to reach the minimum size | DEFERRED | Decision of 26 Dec | Belongs to GRP-4 |
| ADM-11 | Change history with the admin's name | PARTIAL | `A/rules/history/page.tsx:32` | Real test open |
| ADM-16 | Only admins get in | PARTIAL | `apps/admin/src/server/admin.ts:20`, `S/group-svc/…/admin.py:46` | Real test open |

---

# Targets and deliverables of the problem statement

Read from the repository on 26 December, at `c2d8bd2`. **DONE** = shown by a test or a file. **PARTIAL** = part of it exists, or it works but the target was never measured.
**MISSING** = nothing shows it. "None" means that nobody measured it. **No work starts from this table before Pranesh has seen it.**

## Targets

| Target | State | Measured number | Evidence | What is missing |
| --- | --- | --- | --- | --- |
| Invite or join takes effect in under 2 s | PARTIAL | None | `docs/requirements/requirement-tests.md`, T-02 | 20 invitations and 20 joins, timed |
| Live location, p95 under 3 s | PARTIAL | None | The same file, T-04 | 100 position changes, timed |
| Call connected in under 5 s | PARTIAL | None | The same file, T-07 | 20 joins, timed |
| 8 people in a call, stable sound | PARTIAL | None. The server allows at most 8, but 8 real people never tried | `services/call-svc/src/call_svc/models.py:100`, T-07 | A call with 8 accounts |
| Expenses add up exactly | DONE | Not a matter of speed | `services/expense-svc/tests/test_money.py`, `test_ledger.py` | |
| 10 MB photo shared in under 5 s on 4G | PARTIAL | None | `docs/status/feat-media.md:68`, T-05 | Timed uploads. 4G needs an address on the internet |
| Age and size checked by the server every time | DONE | Not a matter of speed | `test_authorize.py`, `test_membership_races.py`, `test_accounts.py` | The acceptance test T-09 with the real admin portal |
| 5,000 users at the same time | MISSING | None. **Known to be out of reach today** | `docs/status/feat-location.md:60`: one process admits 192 live streams. ADR-017 to 025, line 85 | Load test, more instances |
| 500 calls at the same time | MISSING | None | `requirement-tests.md`, T-11 | Load test |
| Rule changes without a release | PARTIAL | Slowest end of access: 2.90 s, limit 5 s (25 December, Identity and LiveKit were stand-ins) | `requirement-tests.md:82`, `tests/e2e/wave3` | The real admin portal, in the morning demo |

Other numbers exist, but they do **not** show a target: on 24 December, ending 126 calls of 8 people in the database took 0.44 to 0.89 s (`docs/status/feat-call.md`). Checking
1,000 people who share their location took 0.85 to 1.39 s, with a limit of 1 s, so in one of three runs most of the sharing ended (`requirement-tests.md`, "Known limit").

## Deliverables

| Deliverable | State | Evidence | What is missing |
| --- | --- | --- | --- |
| Requirements pack | PARTIAL | `docs/requirements/`: `mvp-v1.md`, `business-rules-v1.md` (rules), `requirement-tests.md` (traceability, draft) | User stories: none found in the repository |
| Architecture document and decision records | PARTIAL | `docs/adr/` with ADR-016 to 025 written out, and the register of the earlier ones | The architecture PDF is only in Downloads, not in the repository |
| Threat model | PARTIAL | `docs/threat-model/README.md`, draft | The phone app. A review by somebody independent |
| Web app, deployed | PARTIAL | Runs on this laptop | Deployment |
| Phone app, deployed | PARTIAL | Installable APK, built on 26 December | Not published anywhere |
| Admin portal, deployed | PARTIAL | `apps/admin`, tested with stand-ins | Never ran with the real services. Deployment |
| Automated tests | DONE | `.github/workflows/`, PR #46: all 16 checks passed | |
| Load-test report | MISSING | `tests/load` is empty | Test and report. A large test may cost money |
| Security-test report | PARTIAL | `docs/threat-model/README.md`, "Security tests"; `docs/sbom/`; 17 attack attempts on real services passed on 23 December | One report. Independent penetration test. `tests/security` is empty |
| Dashboards | MISSING | `infra/observability` is empty | Everything |
| Runbooks | PARTIAL | `docs/runbooks/`: four, only for the local stack | Failures in operation, a deployment |
| Restore drill | PARTIAL | `docs/status/wave-1-follow-ups.md:93`: backup of 23 December restored into a separate server, equal | A timed drill (goal: 2 hours), photos, repeating deletions |
| Infrastructure as code (from "Team and roles") | PARTIAL | `infra/compose/` for one computer. `infra/terraform` is empty | AWS |
| Live demo | PARTIAL | `docs/demo/demo-script.md` | It never ran completely. First time on the morning of 26 December |
