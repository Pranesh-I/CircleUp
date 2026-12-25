# Status: feat/mobile (CU-119 to CU-134)

The Android app, [apps/mobile](../../apps/mobile/README.md). Status values: OPEN, DONE, BLOCKED. "Tried on the phone" means: by Pranesh on 25 December 2026, with an
OPPO CPH2689 (Android 16) on a USB cable, against the real services on the laptop.

| Task | Status | What |
| --- | --- | --- |
| CU-119 | OPEN | Development build, navigation, API client generated from the contract, colours and fonts of the design. The tabs for expenses and events are missing |
| CU-120 | OPEN | Camera, microphone and the return address of the sign-in work. Missing: links to invitations, location, notifications |
| CU-121 | DONE | Sign-in with PKCE in the system browser. Tokens in the phone's protected storage. Tried on the phone |
| CU-131 | OPEN | Start, join, mute, leave. A call between the phone and the web was tried and worked for 17 seconds, until it was left. OPEN until one of at least 3 minutes was measured |
| CU-132 | OPEN | A call rings while the app is open: it vibrates, with Join and Decline. Tried on the phone. Missing: ringing while the app is closed, which needs CU-094, and a sound |
| CU-122 to CU-130, CU-133, CU-134 | OPEN | Not started, except for a list of groups and a page for each group |

## Good to know

- **The app reaches the laptop only over the cable** (`adb reverse`). LiveKit's media then goes over TCP.
- A call rings within about 3 seconds: the app asks for new messages every 2.5 seconds while it is in front.
- The native code has paths of more than 260 characters. Windows needs CMake 3.31.6 for that ([README](../../apps/mobile/README.md)).
- `react-native-worklets` and `react-native-reanimated` are pinned to the versions that Expo names. Newer ones do not compile with it.

## Checks, 25 December 2026, Windows

- Contract, lint, types, unit tests and the bundle passed.
- The Android debug build for arm64 succeeded and was installed on the phone. CI does not build Android.
- NOT RUN: a release build, other phones, a screen reader, a bad network, iOS.
