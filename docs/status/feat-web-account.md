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

## Found, and not changed

Both are in the form for addresses on the profile (`apps/web/src/app/(member)/profile/forms.tsx`), which was not part of these tasks:

- It says "We send a code to it" and "Code sent to ...", but no code is delivered until a mail account is set up. The phone app says it more carefully.
- After a wrong code Identity answers `CONTACT_NOT_VERIFIED`, and the page then shows "Verify your email or phone number first." It should say that the code is wrong or has expired. The stand-in
  answers `INVALID_ARGUMENT` instead, so no test noticed.

## Checks, 26 December 2026, macOS

`npm run verify` passed on the finished branch: contract, unit tests, build, lint and all browser tests. The three new parts were looked at in Chromium, the settings also at 390 pixels.
**NOT RUN:** with real services, with a screen reader.
