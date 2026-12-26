# Status: `feat/web-account`

What the web app still lacked for one's own account, from `release/v1.0.0` at `5e31e85`. The same functions and words as on [the phone](feat-mobile-account.md), with the same task IDs.
**Nothing here was tried with real services: NOT RUN.** So every task is OPEN.

| Task | What | State |
| --- | --- | --- |
| CU-205 | Sign out on all devices, on the profile. Asks first, stops sharing the location, then ends every session | OPEN: built, tests pass |
| CU-206 | Choose notifications, in Settings: all of them, or one of the five kinds that the services send today | OPEN: built, tests pass |
| CU-207 | Organizations, on the profile: see one's own, accept or decline an invitation, leave | OPEN: built, tests pass |

## Good to know

- Why only five kinds of notification, what "Sign out on all devices" does not do, and when an invitation appears: see [the phone](feat-mobile-account.md#good-to-know).
- Saving the notifications sends everything as this page knows it. If two devices change them at the same moment, the last one counts.
- Three older tests now look for the button "Sign out" by its exact name, because the profile has a second one.

## Found, and changed afterwards on the other laptop

- **CU-203, the form for addresses:** it promised that a code was sent, but none is delivered until a mail account is set up. It now says what the phone says. A wrong code is now explained as wrong or expired, and the stand-in answers like Identity does.
- **CU-205:** if the answer to "Sign out everywhere" got lost, the next attempt finishes instead of showing an error.
- **CU-206:** the page reads the choices again when somebody comes back to it, so it does not undo what a phone changed meanwhile.

## Not known yet

After "Sign out on all devices", Identity asks for a newer sign-in. In **another** browser, Cognito may still remember the person and give out a sign-in with the old time. If so, that browser keeps saying "Your session ended" until Cognito forgets. To try with a new test account and two browsers.

## Checks, 26 December 2026, macOS

`npm run verify` passed on the finished branch: contract, unit tests, build, lint and all browser tests. The three new parts were looked at in Chromium, the settings also at 390 pixels.
**NOT RUN:** with real services, with a screen reader.

After the changes above, on Windows: types, lint and build passed. Browser tests of the pages concerned: 24 passed, 2 failed while the page's scripts or an answer did not arrive for 25 seconds. That laptop stops all local traffic at times. The notification tests, which had failed, then passed three times in a row (15 of 15). CI runs everything.
