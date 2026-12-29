# Status: `feat/mobile-redesign`

The phone app in the design of 26 December ([plan](../plan-26-december.md)). It stands on `feat/mobile-demo` (PR #50) with `docs/design-tokens-2` (PR #48) and
`feat/contract-group-colour` (PR #49). Merge those first. The version for the morning demo is `feat/mobile-demo`, without this.

| Part | State | Remark |
| --- | --- | --- |
| Shared parts, bottom bar, Home, frame of a group (HOM-1, HOM-3 to HOM-6) | OPEN | Built. Not yet seen on a phone |
| Create a group, members, photos, expenses, events, map, calls, incoming call | OPEN | Built. Not yet seen on a phone |
| **Invitation from the phone: link with the share menu, address, withdraw** (GRP-2, GRP-9) | OPEN | Built. Needs a try with the real services |
| Sign-in, Profile, All groups with search, Settings with "Try it" (SET-1 to SET-3) | OPEN | Built. Wallpaper and position are kept on the phone |
| Group settings: name, description, colour (GRP-10, GRP-15) | OPEN | Built. Needs the server part of `feat/group-update` in the running stack. Until then saving is refused |
| Pages for one expense, one event, one photo, all payments, registration | OPEN | New colours and fonts, the old layout |

## Different from the design, on purpose

- No chat, and a group opens on Photos. Members has Chat's place on the oval, and "Invite people" stands on the Members page.
- No "Add people" in a call, no own wallpaper photo, no pictures for groups, no online state: not built, so there is no button.
- No fixed number for the size of a group. Pages say what the administrators' rule says.
- Accept in the app turns the microphone on and leaves the camera off, like Accept in the notification. Before, the page asked for both.

## Good to know

- An invitation link leads to `CIRCLEUP_WEB_ORIGIN`, `http://localhost:3000` if it is not set. That address works on the laptop only. On another phone, copy the
  link and use "Open an invitation link".
- The light design only. The phone's dark mode does not change the app any more.

## Checks, 26 December 2026, Windows

- Contract, lint, types, unit tests and the bundle passed (`npm run verify`). New tests compare colours, corners and the places on the oval with
  `docs/design/tokens-2.*`.
- Pictures of 23 pages in Chrome at 390 × 844, with sample answers in place of the server and stand-ins for map, calls and camera. This shows the layout only.
- After adding group settings `npm run verify` passed again. The group settings page was not looked at yet.
- **NOT RUN:** on a phone, with the real services, with large text, with a screen reader.

## Tried on the phone, 26 December, 17:27

A release build of `1c10c5e` runs on Pranesh's phone with the local services. By Pranesh's word the screens, the group colour changed on the web and a short call from the laptop work.
**Open:** a call of at least 3 minutes with this build, and an invitation and a change of the group made on the phone.
