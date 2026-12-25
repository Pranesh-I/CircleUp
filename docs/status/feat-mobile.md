# Status: feat/mobile (CU-119 to CU-134)

The Android app, [apps/mobile](../../apps/mobile/README.md). Status values: OPEN, DONE, BLOCKED. "Tried on the phone" means: by Pranesh on 25 December 2026, with an
OPPO CPH2689 (Android 16) on a USB cable, against the real services on the laptop.

| Task | Status | What |
| --- | --- | --- |
| CU-119 | OPEN | Development build, navigation, API client generated from the contract, colours and fonts of the design. The tabs for expenses and events are missing |
| CU-120 | OPEN | Camera, microphone, sign-in, invitation links, notifications and location are written. The links, the location and the notification of a locked phone were not tried on the phone |
| CU-121 | DONE | Sign-in with PKCE in the system browser. Tokens in the phone's protected storage. Tried on the phone |
| CU-131 | OPEN | Start, join, mute, leave. A call between the phone and the web was tried and worked for 17 seconds, until it was left. OPEN until one of at least 3 minutes was measured |
| CU-132 | OPEN | A closed app rings through Firebase: tried on the phone on 26 December, the phone was locked. Written, but not tried: waking the screen, Accept and Decline in the notification |
| CU-122 | OPEN | Sign-out also stops push messages and location sharing. A page says when the account is suspended or deleted. Not tried on the phone |
| CU-123, CU-124 | OPEN | Register, create a group, answer invitations, members, leave, remove, hand over. Not tried on the phone |
| CU-125 | OPEN | Map with large faces, people close together as one marker, pins, and the same as a list. Not tried. On only in builds with `CIRCLEUP_MAP_ORIGIN`, see below |
| CU-126 | OPEN | Share for 15 minutes, 1 hour or 4 hours, also behind other apps, with a bar to stop on every page. Not tried on the phone |
| CU-129, CU-130 | OPEN | See [feat-mobile-expenses-events.md](feat-mobile-expenses-events.md). The menus, the Debts tab and the protected routes are in this branch |
| CU-127, CU-128, CU-133, CU-134 | OPEN | Not started |

## Map and location

- **The map loads directly from OpenFreeMap, for the demo only** (Pranesh, 26 December 2026). This is an exception to ADR-022, by which map tiles come
  through our own server: the phone reaches only the gateway, which has none. OpenFreeMap learns the phone's address and which area it shows, but no names
  or groups. **A route through our own server is needed before a public launch.** It is not built. The demo build sets
  `CIRCLEUP_MAP_ORIGIN=https://tiles.openfreemap.org`. Without it there is no map, and the list shows everything.
- **No permission for the location "all the time".** Sharing goes on behind a permanent notification, started while the app is open. Closing the app ends sending.
- **Live positions are asked for every 1.5 seconds** while the map is in front, not streamed: the stream is silent while nobody moves, so a dead
  connection would look like permission. After 4 seconds without an answer the phone forgets all positions. This costs more requests than the stream.
- **To try on the phone:** positions while the screen is off (some makers stop apps), the notification, removal of a member, both ends of the durations.

## Good to know

- **The app reaches the laptop only over the cable** (`adb reverse`). LiveKit's media then goes over TCP.
- A call rings within about 3 seconds: the app asks for new messages every 2.5 seconds while it is in front.
- The native code has paths of more than 260 characters. Windows needs CMake 3.31.6 for that ([README](../../apps/mobile/README.md)).
- `react-native-worklets` and `react-native-reanimated` are pinned to the versions that Expo names. Newer ones do not compile with it.

## Checks, 26 December 2026, Windows

Contract, lint, types, unit tests and the bundle passed with the map, sharing and the pages of CU-129 and CU-130. The Android app was not built with them yet.

## Checks, 25 December 2026, Windows

- Contract, lint, types, unit tests and the bundle passed.
- The Android debug build for arm64 succeeded and was installed on the phone. CI does not build Android.
- NOT RUN: a release build, other phones, a screen reader, a bad network, iOS.
