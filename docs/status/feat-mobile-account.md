# Status: `feat/mobile-account`

What the phone app still lacked for one's own account, from `release/v1.0.0` at `5e31e85`. **Nothing here was tried on a phone or with real services: NOT RUN.** So every task is OPEN.

| Task | What | State |
| --- | --- | --- |
| CU-200 | End a call for everybody, for who started it and the group's owner. Asks first | OPEN: built, tests pass |
| CU-201 | Report a member, the group, a photo or an event, with the choices and words of the web app | OPEN: built, tests pass |
| CU-202 | Change one's name | OPEN: built, tests pass |
| CU-203 | Add an email address or phone number, verify it with a code, ask for a new code | OPEN: built, tests pass. No code is delivered until a mail account is set up, and the page says so |
| CU-204 | Each person's share while an expense is typed, divided exactly like the server does | OPEN: built, tests pass |
| CU-205 | Sign out on all devices. Asks first, stops sharing the location, then ends every session | OPEN: built, tests pass |
| CU-206 | Choose notifications: all of them, or one of the five kinds that the services send today | OPEN: built, tests pass |
| CU-207 | Organizations: see one's own, accept or decline an invitation, leave | OPEN: built, tests pass |

## Good to know

- The pages are `/account/name`, `/account/contacts`, `/account/notifications` (from Settings) and `/account/organizations`. Reporting is `/groups/[groupId]/report`.
- **Notifications:** the contract has 13 kinds, but the services send only five to phones: incoming call, group invitation, event changed, reminder, event started. There is no switch for
  the others, and none for email or SMS while those are not delivered. What is saved for them stays as it is.
- **Sign out on all devices** ends the sessions, but the server keeps the push addresses of the other phones. So a closed phone may still ring until CircleUp is opened there. The page
  says so. To change it, `RevokeMySessions` would have to make Notification forget the devices. That is a change in the services, so it was not made.
- The server cannot say whether a code was delivered. The page for addresses says what it means if none arrives.
- An invitation to an organization appears only if the invited address is verified on the account.

## To try by hand

1. Call between two people: the one who started it and the group's owner see "End call for everybody", a third member does not. After "End call" everybody is out.
2. Members, a photo, an event: "Report". The report appears in the admin portal.
3. Profile: change the name, and look at it on the web.
4. Add an expense: the shares stand next to the names and are the same after saving.
5. Settings, Notifications: switch off "Incoming calls", close the app, call: the phone stays silent. Switch it on again.
6. With a **new test account only**: accept and leave an organization, and sign out on all devices.

## Checks, 26 December 2026, macOS

`npm run verify` passed on the finished branch: contract, unit tests, types, lint and bundle.
**NOT RUN:** on a phone, with real services, with a screen reader, with large text. The pages themselves were not looked at: the unit tests check what is sent and what a refusal or a missing connection leads to.
