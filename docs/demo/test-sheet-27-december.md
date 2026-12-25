# Test sheet for 27 December 2026: T-01 to T-11 and CU-140

For the person who tests. Fill in **Result** with PASS, FAIL or NOT RUN while testing. It is empty on purpose: nothing here has been run.

## Rules

- **PASS:** the step was done with the real services, and exactly what the sheet expects happened.
- **FAIL:** something else happened. Write down what, and the request ID from the error message. A repeat that works does not turn a FAIL into a PASS: note both.
- **NOT RUN:** not done, or done only with fakes, or only in part.
- A test as a whole is PASS only if **all** its steps are PASS and nothing under "Missing for a PASS" is still missing.
- For each test the [baseline](../requirements/baseline-v2.md#acceptance-and-completion) asks for commit, environment, input, expected and actual result, time and evidence.
- **TO CONFIRM** marks phone steps. The phone screens are not built yet, so the button names are missing. M numbers are those of the [design](../design/README.md).
- Words in **bold** in the steps are on the screen exactly like this at `82a95ad`.

**The full scenarios of T-01 to T-11 are on page 37 of the architecture PDF, which is not in the repository.** These steps were derived from the
[baseline](../requirements/baseline-v2.md) and the [business rules](../requirements/business-rules-v1.md). Compare them with page 37 before you call a test PASS.

## The run

| | |
| --- | --- |
| Commit of the stack, web app and admin portal | |
| Computer, system, browser and version | |
| Phone, system and app version | |
| Network | |
| Tester | |
| Start and end (IST) | |
| Where the evidence is | |

## Result

| Test | Covers | Missing for a PASS, as known on 25 December | Result |
| --- | --- | --- | --- |
| T-01 | Sign-in, profile, age, organizations | Mobile app. Account deletion is not built | |
| T-02 | Groups and invitations, p95 under 2 s | Email and SMS provider. Mobile app. A measurement | |
| T-03 | Location: stop, replay, recovery | Mobile app | |
| T-04 | Live location, p95 under 3 s | Mobile app. A measurement; its method is open (OPEN-15) | |
| T-05 | Photos, p95 under 5 s | Mobile app. Measurements on the approved network and on 4G | |
| T-06 | Exact finances | Mobile app | |
| T-07 | Call of eight people, connected under 5 s | Eight accounts and devices, a second computer, a phone. LiveKit is set up for one computer only | |
| T-08 | Events, answers, reminders, call or notify | Push provider. Mobile app | |
| T-09 | Rule changes and administration | CU-140 | |
| T-10 | Architecture: containers, ports, mTLS, CI | | |
| T-11 | 5,000 users, 500 calls, security, restore | Load environment, which costs money and needs Pranesh's approval; an independent penetration test; dashboards | |
| CU-140 | Admin portal with the real services | A way to start it next to the stack. A report to handle | |

## Before you start

| Needed | For |
| --- | --- |
| **A**, platform administrator, and **B**, member. Both registered, verified, 18 or older | Everything |
| **C**, a third account | T-02, T-06, T-09 |
| Two sign-ins without a CircleUp account, each with an organization invitation from the [operator command](../identity.md#first-organization-and-administrator) | T-01 |
| An organization "Test Org" with B as its administrator and A outside it | T-09, CU-140 |
| Three separate browser profiles, one for each person | Everything |
| `STORAGE_ORIGIN`, `MAP_ORIGIN` and `LIVEKIT_ORIGIN` set, LiveKit running | T-03 to T-05, T-07 |
| `http://localhost:3200/auth/callback` and `http://localhost:3200/` registered in Cognito (Pranesh) | CU-140 |

**Order:** T-10, then CU-140 1 to 4, T-01, T-02, T-06, T-05, T-03, T-04, T-08, T-07, then T-09 and the rest of CU-140, because they change rules
and suspend people. T-11 last.

**Write down the rules in force before T-09, and put them back afterwards.** They count for every group on the stack. Do not run a build beside T-03, T-04 and T-07.

## T-01: Sign-in, profile, age, organizations

| Step | Do | Expected | Result | Evidence and notes |
| --- | --- | --- | --- | --- |
| T-01.1 | A: `http://localhost:3000`, **Sign in**, sign in at Cognito | **Your groups** | | |
| T-01.2 | A new person opens `http://localhost:3000/onboarding#<token>`, clicks **Sign in to continue**, enters **Display name** and a **Date of birth** of 27 December 2008, clicks **Activate my account**. Do it after 05:30 IST, because the age counts in UTC | "Welcome, …" and "Your account is active." Exactly 18 is old enough | | |
| T-01.3 | Another new person does the same with 28 December 2008 | "You do not meet the age requirement." at the date of birth. No account | | |
| T-01.4 | The same person enters a made-up **Invitation code** | Refused, no account | | |
| T-01.5 | The person of T-01.2 opens **Profile** | The verified address, and the organization that invited them. The date of birth is not shown | | |
| T-01.6 | They change **Display name**, **Save name**, reload | "Your name was saved." The new name stays | | |
| T-01.7 | **Sign out**, then open `http://localhost:3000/groups` | The sign-in page, not the groups | | |
| T-01.8 | **TO CONFIRM** (M1, M5): B signs in on the phone | The same name and groups as on the web | | |
| T-01.9 | **TO CONFIRM** (M2, M4): registration and sign-out on the phone | As on the web | | |

## T-02: Groups and invitations

| Step | Do | Expected | Result | Evidence and notes |
| --- | --- | --- | --- | --- |
| T-02.1 | A: **Create a group**, **Name** "Test", **Create group**, **Back to Test** | **Waiting for members**, "1 member" | | |
| T-02.2 | A: **Invite people**, **Create invitation link**, **Copy link**. B opens it, **Join group** | B sees A's name first, then the group. For A after a reload: **Active**, "2 members" | | |
| T-02.3 | C opens the same link | "This invitation is not valid. It may have been withdrawn, or already used." | | |
| T-02.4 | A: enters C's verified address, **Send invitation**. C opens **Groups**, clicks **Decline** | C sees it under **Invitations for you**, and it disappears. C is no member | | |
| T-02.5 | A invites C again, then clicks **Withdraw**. C reloads **Groups** | The invitation is gone for both | | |
| T-02.6 | A invites C again, C clicks **Join group** | "3 members" | | |
| T-02.7 | A opens the group | **Leave this group** says that another owner is needed first. A cannot leave | | |
| T-02.8 | A: **Make owner** next to B, confirm. Then A: **Leave group**, **Leave** | B has the badge **Owner**. A no longer sees the group | | |
| T-02.9 | B: **Remove** next to C, confirm. C opens the group's old address | C has no access | | |
| T-02.10 | With one place left, two people click **Join group** at the same moment (set the limit as in T-09.1) | One joins. The other reads "This group is full." | | |
| T-02.11 | Measure at least 20 invitations and 20 joins, from the click to the effect | p95 under 2 s for both. Write down number, method and network | | |
| T-02.12 | Invite somebody by email and by SMS | The message arrives. Without a provider: NOT RUN | | |
| T-02.13 | **TO CONFIRM** (M3, M5, M7): invitation, joining and leaving on the phone | As on the web | | |

## T-03: Location, stop, replay, recovery

A and B are in one active group with the page **Map** open.

| Step | Do | Expected | Result | Evidence and notes |
| --- | --- | --- | --- | --- |
| T-03.1 | A: **Start sharing** without the tick | "Agree first, so that nobody shares by mistake." Nobody sees A | | |
| T-03.2 | A: **15 minutes**, tick, **Start sharing** | A sees "You share your location with …" on every page. B sees A under **Live** without a reload | | |
| T-03.3 | A: **Stop sharing** | A disappears for B within 5 s | | |
| T-03.4 | B reloads. In A's browser tools, send A's last position request again | The request is refused. A does not come back | | |
| T-03.5 | A shares for **15 minutes** and waits | It ends by itself at the time shown | | |
| T-03.6 | A shares. The owner removes A from the group | A disappears for the others within 5 s and has no access to the map | | |
| T-03.7 | A shares. Stop only the container `location-worker`, wait 30 s, start it. A moves (browser tools, "Sensors") | The new position appears for B after the start. No old one appears | | |
| T-03.8 | A: **Pin where I am** with a label. Later **Delete**, **Delete pin** | B sees it after a reload, with "until" 24 hours later. After deleting it is gone | | |
| T-03.9 | One hour after T-03.3, look into Location's database and Redis (laptop 1) | No coordinates of the ended sessions. Put none into the notes | | |
| T-03.10 | **TO CONFIRM** (M9, M10): B shares and stops on the phone, also with the app in the background and with permission refused | Visible sign while sharing. Stopping works. Without permission nothing is shared | | |

## T-04: Live location under 3 seconds

| Step | Do | Expected | Result | Evidence and notes |
| --- | --- | --- | --- | --- |
| T-04.1 | Fix the method first (OPEN-15): number of samples, clocks, network. Approved network: 25 Mbps up, 50 Mbps down, 100 ms delay, 1% loss | Written down before measuring | | |
| T-04.2 | A changes position at least 100 times (browser tools). Measure from **sending** to the display at B. The app sends at most every 5 s, so do not measure from the movement | p95 under 3 s. Keep all values | | |
| T-04.3 | **TO CONFIRM** (M9, M10): the same from phone to web and from web to phone | p95 under 3 s | | |

## T-05: Photos

| Step | Do | Expected | Result | Evidence and notes |
| --- | --- | --- | --- | --- |
| T-05.1 | A: **Photos**, a JPEG, **Add photo**. Repeat with PNG and WebP | "Your photo was added." The preview appears after some seconds | | |
| T-05.2 | B opens the photo, **Download** | The picture, with A's name | | |
| T-05.3 | A JPEG of exactly 10,000,000 bytes, and one of 10,000,001 | The first is added. The second: "This file has 10,000,001 bytes. The most is 10,000,000." | | |
| T-05.4 | A text file renamed to `.jpg` | Refused: "This file is not a complete JPEG, PNG or WebP picture, …" | | |
| T-05.5 | A photo with a place in its data. B downloads it and looks at the data | No place | | |
| T-05.6 | Copy the address of a photo's picture and open it after 61 s | Refused | | |
| T-05.7 | Set **Photo storage of a group** just above what is used (T-09), then add a larger photo | "There is not enough space left in this group for this photo." Existing photos stay | | |
| T-05.8 | C, who is no member, opens the album's address | No access | | |
| T-05.9 | 10,000,000 bytes on the approved network, at least 20 times: from the start of the upload until B has downloaded the original | p95 under 5 s | | |
| T-05.10 | **TO CONFIRM** (M11, M12): add from camera and library, look, download | As on the web | | |
| T-05.11 | **TO CONFIRM:** T-05.9 with a phone on real 4G. Over a USB cable it does not count | Values reported | | |

## T-06: Exact finances

A new group with A, B and C, currency INR. **Expenses**, then **Add an expense**.

| Step | Do | Expected | Result | Evidence and notes |
| --- | --- | --- | --- | --- |
| T-06.1 | A paid 100.00, **Equally**, all three | One share of INR 33.34 and two of INR 33.33. The balances add up to 0 | | |
| T-06.2 | A paid 100.00, **By amount**: 50, 30, 10 | "INR 10.00 is not divided yet." Nothing is saved. With 50, 30, 20 it is | | |
| T-06.3 | A paid 0.10, **By percentage**: 33.33, 33.33, 33.34 | Shares that add up to exactly INR 0.10 | | |
| T-06.4 | A: **Void expense**, **Void** for all three expenses | Marked **Voided**. All balances **Even** | | |
| T-06.5 | B paid 20.00 for A and B. C paid 20.00 for B and C | A owes INR 10.00, B is **Even**, C gets back INR 10.00. **Fewer payments** has one line: A to C, INR 10.00 | | |
| T-06.6 | A: **Record a payment** with B, enter 10.01 | "At most INR 10.00 can be recorded now." | | |
| T-06.7 | A: 10.00, **Record payment** | The debt stays. A can only **Withdraw**, not confirm it | | |
| T-06.8 | B: **Confirm**, **Confirm** | A's debt to B is gone. **All payments**: **Confirmed** | | |
| T-06.9 | Add an expense, cut the network right after the click, reconnect, click again without a reload | The expense exists once | | |
| T-06.10 | B owes C and leaves the group. B opens **Debts** | B sees only their own debt and can still settle it. The group's expenses are closed to B | | |
| T-06.11 | **TO CONFIRM** (M13 to M15): repeat T-06.1, T-06.7 and T-06.8 on the phone | The same amounts as on the web | | |

## T-07: Calls

| Step | Do | Expected | Result | Evidence and notes |
| --- | --- | --- | --- | --- |
| T-07.1 | A: **Calls**, **Start an audio call**, **Join call**. B: **Open call**, **Join call** | Both hear each other | | |
| T-07.2 | The same with **Start a video call** and **Camera** on | Both see and hear each other | | |
| T-07.3 | A switches **Microphone** off and on | B hears nothing, then A again. B sees "Microphone off" | | |
| T-07.4 | A new call rings B. B: **Decline** | A sees "Declined: …". B can still join later | | |
| T-07.5 | B: **Leave call**. A: **End call for everybody**, **End call** | B is out and A stays. Then the call is under **Earlier calls** with both names | | |
| T-07.6 | Cut B's network for 5 s, then for 60 s | After 5 s it comes back by itself. After 60 s "The connection to the call was lost. You can join again.", and **Join again** works | | |
| T-07.7 | The owner removes B from the group during a call | B is out within 5 s and cannot join again | | |
| T-07.8 | Stay in a call for 10 minutes, with nothing heavy running beside it | Nobody falls out | | |
| T-07.9 | A and B on two computers | Sound and video both ways | | |
| T-07.10 | Eight people in one call. Fix the length first (OPEN-15) | All eight hear each other, nobody falls out | | |
| T-07.11 | A ninth person joins | "This call is full. Somebody has to leave before you can join." | | |
| T-07.12 | At least 20 joins on the approved network, from **Join call** to first sound | p95 under 5 s | | |
| T-07.13 | **TO CONFIRM** (M18, M19): the phone rings, joins, mutes, leaves | Sound both ways with the web | | |

## T-08: Events

| Step | Do | Expected | Result | Evidence and notes |
| --- | --- | --- | --- | --- |
| T-08.1 | A: **Events**, **Plan an event**: start in 15 minutes, a place, **Start an audio call**, **10 minutes before**. **Plan event** | The event with time, place, "An audio call starts" and the reminder | | |
| T-08.2 | B: **Yes**, then **Maybe**, then **No**, then **Yes** | A sees each answer after a reload, always only one for B | | |
| T-08.3 | Wait until 10 minutes before the start | One reminder each for A and B in Notification's records. On a device: only with a push provider, otherwise NOT RUN | | |
| T-08.4 | Wait until the start | The event is **Started**. **Calls** shows one call, "It was started by an event." | | |
| T-08.5 | A second event with **Notify everybody**. Wait for the start | **Started**, no call | | |
| T-08.6 | A third event. A: **Start a call now**, **Start call** | The call starts at once, and not a second time at the planned start | | |
| T-08.7 | A: **Change event**, another time, **Save changes** | B sees the new time. The reminder follows it | | |
| T-08.8 | A: **Cancel event**, **Cancel event** | **Cancelled** for both. Nothing happens at the start | | |
| T-08.9 | An event in another **Time zone** | Shown in the event's zone and in one's own | | |
| T-08.10 | **TO CONFIRM** (M16, M17): plan and answer on the phone, and get the reminder there | As on the web, and a message on the phone | | |

## T-09: Rules take effect

A changes them in the admin portal: **Rules**, **Change rules**, **Check and publish**, a **Reason**, **Publish now**. The effect is checked in the member app.
**No step may need a build, an installation or a restart.** The screens themselves are tested under CU-140.

| Step | Do | Expected | Result | Evidence and notes |
| --- | --- | --- | --- | --- |
| T-09.1 | **Most members of a group**: 2. C accepts an invitation to a group with two members | "This group is full." Nobody is removed from larger groups | | |
| T-09.2 | **Largest photo**: 1. B adds a photo of 2 MB | Refused, and the form says "At most 1 MB." Old photos stay | | |
| T-09.3 | B is in a call and shares the location. **Youngest age to be in a group**: one more than B's age | Within 5 s B is out of the call and no longer on the map. B is still a member | | |
| T-09.4 | A and B are in a call for more than a minute. **Longest call**: 1 | The call ends | | |
| T-09.5 | A and B are in a call. **Switch off** next to **Calls**, **Switch off now** | Out within 5 s. "Calls are switched off for this group." The rest works | | |
| T-09.6 | Switch off **Location**, **Photos**, **Expenses** and **Events**, one after the other | Each page says that it is switched off. Debts can still be settled | | |
| T-09.7 | Rules for "Test Org", **Most members of a group**: 3. Compare a group of Test Org with one outside | 3 counts only in Test Org | | |
| T-09.8 | Rules for "Test Org": 50, while everybody has 20 | 20 still counts | | |
| T-09.9 | Everybody: **Youngest age to be in a group** 30, **Oldest age to be in a group** 20 | "This does not fit: …" Nothing is published | | |
| T-09.10 | **Youngest age to register**: 30. A new person of 25 registers | Refused. Accounts that exist stay | | |
| T-09.11 | Put back the rules written down before | The same values as before, as a new version | | |

## T-10: Architecture

On the computer with the stack, from the repository root.

| Step | Do | Expected | Result | Evidence and notes |
| --- | --- | --- | --- | --- |
| T-10.1 | `docker compose -f infra/compose/compose.yaml --profile services ps` | The eight services, gateway, `location-worker`, PostgreSQL, Redis, RabbitMQ and storage are `healthy` | | |
| T-10.2 | Look at the published ports in the same list and in `docker ps` | Only on `127.0.0.1` for web, admin, photos and phone, and LiveKit's [documented ports](../../infra/livekit/README.md#connections). None for a service, database or broker | | |
| T-10.3 | `node scripts/infra/verify-mtls.mjs` (a project of its own) | Passes: missing, foreign and wrong certificates are refused | | |
| T-10.4 | Read `infra/compose/compose.yaml` and the running containers: one database and one role for each service | No service has access to another one's database | | |
| T-10.5 | T-03.2 and T-03.7 | A position goes through Redis and the worker into the database, and survives a stop of the worker | | |
| T-10.6 | CI on the tested commit | All jobs are green, first attempt noted. `mobile-verify` counts only if the mobile app is in the commit | | |
| T-10.7 | Protection of `release/v1.0.0` on GitHub (Pranesh) | No direct push, checks are required | | |

## T-11: Load, security, restore

**Do not start T-11.1 without Pranesh's approval**, because it can cost money. A run on the laptop does not show this target.

| Step | Do | Expected | Result | Evidence and notes |
| --- | --- | --- | --- | --- |
| T-11.1 | 30 minutes with 5,000 connected users, 500 calls of 8 people and 1,000 people sharing their location | Under 1% unexpected failures, all time targets kept | | |
| T-11.2 | Penetration test by somebody independent | Report, no open serious finding | | |
| T-11.3 | Restore a backup into a separate, empty environment | At most 15 minutes of data lost, running again within 2 hours. Deleted and expired data does not come back (OPEN-16) | | |
| T-11.4 | Dashboards and alerts | They show the load of T-11.1, and a stopped service raises an alert | | |
| T-11.5 | Open the deployed apps | They work outside the laptop | | |

## CU-140: Admin portal with the real services

`http://localhost:3200`, with the real gateway, Identity, Group, Media and Cognito. It passed its tests with fakes only.

| Step | Do | Expected | Result | Evidence and notes |
| --- | --- | --- | --- | --- |
| CU-140.1 | A: **Continue to sign in** | "Hello, …" and "You are a platform administrator." | | |
| CU-140.2 | C, who administers nothing, signs in | **You are no administrator** and **Sign out**. The address `/rules` does not open either | | |
| CU-140.3 | B, administrator of Test Org, signs in | "You are an administrator of an organization.", and only the groups of Test Org under **Groups** | | |
| CU-140.4 | A: **Sign out** | Back at the portal's start page, no error page of Cognito. `/rules` asks for a sign-in | | |
| CU-140.5 | A: **Accounts**, part of C's name, **Search**. Then C's whole email address | C both times, with status, contacts and organizations | | |
| CU-140.6 | C is in a call and shares the location. A opens C: **Suspend this account**, **Reason**, **Suspend now** | **Suspended**. C is out of the call and off the map within 5 s, and reads **This account is not active** on the next page | | |
| CU-140.7 | A: **Reinstate this account**, **Reason**, **Reinstate now** | **Active**. C can use the app again. The call does not resume | | |
| CU-140.8 | A opens their own account | "You cannot suspend your own account." No button for it | | |
| CU-140.9 | A: **Groups**, finds a group with a running call, **Suspend this group**, then **Reinstate this group** | The call ends within 5 s. Members see **Suspended** and can leave and settle debts. Afterwards it works again | | |
| CU-140.10 | A: **Organizations**, **New organization**, **Name** and **Region** IN, **Create organization** | The page of its invitations | | |
| CU-140.11 | A: **Email address**, **Send invitation** | Without a provider: "The invitation could not be sent. …", and none is stored. With one, it arrives | | |
| CU-140.12 | B: Test Org, new **Name of the organization**, **Save name** | The new name, also in the member's profile | | |
| CU-140.13 | B: **Make administrator** next to a member, then **Make member** | The role changes both times. That person gets and loses access to the portal | | |
| CU-140.14 | B is the only administrator and clicks **Make member** next to themselves | Refused, because it is the last administrator | | |
| CU-140.15 | A: **Rules**, compare every value with the [approved ones](../requirements/business-rules-v1.md#feature-defaults-and-tightened-limits-open-05) | The same, or changed on purpose | | |
| CU-140.16 | A: **Change rules**, one value, **Check and publish** without a **Reason** | "Say why, in a few words." Nothing is published | | |
| CU-140.17 | With a reason, **Publish now** | "Published. Version … counts from now on, without a restart." | | |
| CU-140.18 | Open **Change rules** in two windows. Publish in the first, then in the second | The second publishes nothing, shows what changed, and keeps its entries | | |
| CU-140.19 | B: **Rules** for Test Org, publishes one. B then opens the address `/rules/edit` for everybody | The first works. The second does not | | |
| CU-140.20 | A: **Earlier versions** | All versions with time, name, reason and change. One is **In force** | | |
| CU-140.21 | A: **Audit log** | The suspensions, reinstatements and rules from above, with name, time and reason | | |
| CU-140.22 | Create a report about a photo with `POST /v1/reports`. **Neither app has a screen for it.** Then **Reports** | The report is **Open** | | |
| CU-140.23 | **Start the review**, **Look at the photo** | **In review**. The photo appears, and the audit log has one entry for each look | | |
| CU-140.24 | **Delete the photo**, **Reason**, **Delete now**. Then **Resolve**, a reason, **Resolve now** | The photo is gone in the member app. **Resolved**, and it cannot be opened again | | |
| CU-140.25 | A second report: **Dismiss**, a reason, **Dismiss now** | **Dismissed**. The photo stays | | |
| CU-140.26 | A looks for a report from a group of Test Org | Not in A's list. B sees it | | |

## Open before the test

1. **Start of the admin portal.** The repository has no instructions for running it next to the stack. `https://api-gateway:8080` exists only inside the Docker network, so it needs a container there or another approved way.
2. **Reports.** Somebody has to send `POST /v1/reports` as a member. If nobody can, CU-140.22 to CU-140.26 are NOT RUN.
3. **Phone.** Replace "TO CONFIRM" with the real steps once the mobile app is merged. Until then these rows are NOT RUN.

## After the test

- Put the rules back (T-09.11), reinstate everybody and every group, and switch all features on.
- For each FAIL: step, what happened, request ID, time.
- Copy only real results into the [requirement table](../requirements/requirement-tests.md).
