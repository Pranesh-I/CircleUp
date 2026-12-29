# Status: feat/web-calls (CU-117, CU-118)

Status values: OPEN, DONE. The repository does not say how the two tasks divide the work, so the split below is ours.

| Task | Status | What |
| --- | --- | --- |
| CU-117 | DONE against fakes, OPEN with the real LiveKit | Start, join, sound and pictures, microphone and camera, leave, earlier calls, the open call on the group's page, configuration and headers |
| CU-118 | DONE against fakes, OPEN with the real LiveKit | Decline, end for everybody, calls from events, interruption and return, every way a call can end, time limit, device problems |

**The fakes do not prove that the real services work.** The fake Call follows `services/call-svc` as read from its code. The fake LiveKit speaks the
signalling of `/rtc/v1` and passes real WebRTC sound and pictures through a hidden Chromium on the same computer. No real LiveKit was used here.

## Decided by Pranesh, 25 December 2026, and how it is built

| Decision | Built |
| --- | --- |
| Token only in the WebSocket address to `LIVEKIT_ORIGIN`, in memory only | `src/lib/call-connection.ts`. An address from the API that is not exactly the configured one is refused before connecting |
| livekit-client 2.26.3, pinned | Yes. Loaded only when somebody joins. For the tests `@livekit/protocol` 1.56.0, which livekit-client brings along anyway, is named as a development dependency |
| Camera, microphone and LiveKit on the call page only | `src/proxy.ts`. A browser keeps the permissions of the page it loaded, so the call page is entered and left with a full page load |
| No ringing on every page | The group's page and the Calls page show the open call. They look again when somebody comes back to the window, not on a timer: a timer would keep a forgotten session signed in |
| `HAS_CALLS` on, hidden without `LIVEKIT_ORIGIN` | The constant is gone. The configuration decides: menu, group page, event form, "Start a call now", and the pages themselves (not found) |
| Large face for mobile only | On the web, faces of 72 px in the call |

## The token

- After a failed connection livekit-client repeats the token in a web request to `/validate`, and for LiveKit Cloud it also sends it to `/settings/regions`.
  Chromium blocks both with `connect-src wss://...`. By our reading of the CSP standard, a browser may accept `https` there too. We tested Chromium only.
  So the call page also refuses every web request to LiveKit's host itself. The policy is as approved.
- **Left over:** when a WebSocket fails, Chromium writes its address, with the token, to the developer console of that person's own browser. A page cannot
  prevent that. The token lives for 30 seconds and opens one seat in one call. The app itself logs nothing, and the library's log is switched off.
- A reconnection to another LiveKit Cloud region is not possible, because only one address is allowed.

## Choices to know about

- The page for starting a call names no limits. An administrator can change them, and the API tells members the number of people and the end only for a
  call that exists already.
- Everybody, also the person who starts a call, sees the microphone and camera switches first and then presses "Join call". The camera starts off.
- A call from an event is joined with everything off, as the API demands (`joinWithMediaOff`).
- Leaving stops sound and picture first and tells the API afterwards. If that fails, Call notices the absence after 10 seconds.
- A microphone that is off is released, so the browser's own recording sign goes out.
- New operations for the browser: start, join, decline, leave, end, media state. No administration.

## Tests

- `unit/call-connection.test.ts`, `unit/config.test.ts`, `e2e/calls.spec.ts`, `e2e/events.spec.ts`. The browser tests now start a second app without LiveKit.
- Two browsers see and hear each other. The token is looked for in addresses, headers, request bodies, the page, its storage and the console, also after a
  failed connection and after a reconnection.
- The tests for starting a call from an event are back. "Offers no calls, but keeps one that another app has planned" stays, and runs without LiveKit.
- `npm run verify` in full on `3503f68`, 25 December 2026, macOS, Node 24: passed. 123 unit tests and 126 browser tests in Chromium.
- Web-verify failed in CI on PR #35 with a false alarm: the tests looked for `eyJ`, and Next's random cache code in an address contained it. They now look
  for `eyJhbGciOi`, the coded start of a real token header, in all the same places. Both fakes refuse to issue a token that starts differently. Shown once
  with a token put into an address on purpose (undone): the test failed at "addresses".
- The first run, before that: `npm run verify` in full on `f14cb2c`, with `release/v1.0.0` at `4e91914` merged in, 25 December 2026, macOS, Node 24: passed. Contract, lint, build,
  123 unit tests and 126 browser tests in Chromium.
- The full run before that failed in one browser test, and it was right: a second quick press on the microphone switch was lost, so the microphone stayed off.
  Fixed in `f14cb2c`. The last press now counts, the switch keeps the keyboard focus, and the test covers both.
- The call screens were measured at 1280 and 360 px, light and dark: no contrast under 4.5, no target under 44 px, nothing too wide.

## To check with the real LiveKit

1. Sound and picture between two computers, in both directions, for 10 minutes. Then with a phone's browser.
2. `LIVEKIT_ORIGIN` and Call's `CIRCLEUP_LIVEKIT_PUBLIC_URL` are the same. If not, joining says that calls are not set up correctly.
3. Cut the network for 5 seconds (it comes back by itself) and for 30 seconds (it says that the connection was lost, and "Join again" works).
4. Remove somebody from the group during a call: out within 5 seconds. End the call, and let one reach its time limit.
5. Firefox and Safari: join, sound, the switches. After a failed connection, LiveKit's log must show no request to `/validate`.

## Open

- **For Pranesh:** `docs/design/README.md` still says that there are no switches yet and lists W11 as to be built. Not changed, because this branch may only
  change `apps/web` and this file.
- If a call ends while somebody's connection is interrupted, their page says so only after about 45 seconds (measured with the fakes). LiveKit's library
  keeps trying for that long.
- Not tested: other browsers, a real phone, a screen reader, several networks, TURN, eight real cameras at once.
