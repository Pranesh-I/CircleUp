# Status: feat/web-locations (Wave 4, Track D, PR 4)

Tasks CU-111 and CU-112, based on `feat/web-events` (CU-116) at 7576e5b. Status values: OPEN, DONE, BLOCKED. DONE means every criterion below was
met and its tests ran and passed **against the fakes**. The criteria were written for this track, because the repository defines none per
task. They derive from the [business rules](../requirements/business-rules-v1.md), the [API contracts](../api-contracts.md), the code of
Location and the conditions with which Pranesh approved the design.

**The fakes do not prove that the real services work.** They check every request and response against the frozen OpenAPI document and
follow the rules of Location as read from its code. Nothing here has run against the real gateway or Location. The coordination chat
tests that later, above all the five seconds after a removal, of which Location itself may take three.

| Task | Status | Evidence (in `apps/web/tests`) |
| --- | --- | --- |
| CU-111 map and pins | DONE | `e2e/location.spec.ts`, `unit/map-source.test.ts` |
| CU-112 live sharing | DONE | `e2e/live-location.spec.ts`, `unit/live-stream.test.ts`, `unit/live-feed.test.ts`, `unit/sharing-session.test.ts` |

On 25 December 2026, on macOS with Node 24: `npm run verify` passed in full (contract, lint, unit, build with type check, browser tests in
Chromium). Afterwards `feat/web-events` was merged again and the repeat for still devices was added. Since then only the build, lint, the new unit
test and the browser tests of live sharing ran, and passed. The full run follows before the PR. The map was also looked at once with the real provider. Other browsers, screen readers and real phones were not tested.

## The conditions, and where they are met

| Condition | How |
| --- | --- |
| Stream: signed-in members only | Session and CSRF token here, membership at the gateway. The access token stays on the server |
| It ends with the web session | Checked twice a second. Looking does not count as activity |
| A token refresh does not extend it | It ends when the token that opened it expires. The browser then has to ask again |
| Removal within 5 seconds in total | Location and the gateway end it. If they fall silent, the server ends it after 1.5 seconds, and the page forgets all positions 2 seconds after the last word |
| No position in logs | Tested, also for groups, people, tokens and map tiles |
| Several open tabs | Three streams per session. A newer tab replaces the oldest, which says so. Tabs in the background have none. Tested with eight tabs |
| Map: one fixed address, checked numbers, limits | `MAP_ORIGIN`. Zoom 0 to 14, one font, no redirects, 5 seconds, 2 MB, 600 parts a minute for each session |
| Nothing about the person passed on | No cookie, token, address or referrer. User-Agent `CircleUp-Web` |
| Only what somebody looks at | Nothing is loaded ahead. The server keeps up to 32 MB in memory for an hour, without who asked |
| Credit shown, list works without the map | Always written below the map. Tested without a provider, with a failing one and without WebGL |
| Headers | Only `geolocation=(self)` and `worker-src 'self'` were added |
| Packages | Exact versions, licences below, `npm audit`: 0 vulnerabilities |

## Needs a decision or a look

- **Production needs `MAP_ORIGIN`** (`https://tiles.openfreemap.org`) and a way out to it. Without it the page shows only the list.
  OpenFreeMap is free, without a contract or a guarantee.
- **The way to the gateway must allow WebSockets,** and whatever stands before the web app must not collect or delay `text/event-stream`.
- **The limits count for one web server.** Sessions are in its memory too, so several servers need a shared store first.
- **A browser sends only while CircleUp is open,** and phones pause pages in the background. The form says so. The mobile app has to do better.

## Why an inactive session stays open while sharing

- **Why:** somebody who shares usually does not touch the page. If the session ended after 60 minutes without a click, the device would stop
  sending, but the group would still see the last position, for up to four hours. The bar with "Stop sharing" would be gone until the next sign-in.
- **How:** each position that this device sends counts as activity. A device that lies still repeats its last position once a minute, with the
  time when it was measured. `SESSION_IDLE_MINUTES` must therefore be more than 2.
- **When it ends:** when sharing is stopped, runs out or is ended by the server, the page sends nothing more. The session does not end at that
  moment: the usual limit for inactivity counts again from the last position. The maximum of 12 hours always applies.
- **What does not count:** watching the live map, and sharing that another device or an earlier page load started.
- **Tests:** `unit/sharing-session.test.ts` ("sending positions keeps the session open; once sharing ends, the usual limit for inactivity counts
  again") and `e2e/live-location.spec.ts` ("a device that lies still repeats its position until sharing is stopped").

## How it works

- **Sharing** needs a tick for every session, then the browser's permission. A bar on top of every page shows it, with a button to stop.
- **After a reload** the bar says that sharing goes on, but this page sends nothing until asked. The last position stays visible to the group.
- **Signing out** stops sharing first. If that fails, it says so and offers to sign out anyway.
- **A position** is sent at most every 5 seconds, and once a minute if nothing changes. Only the latest one is sent again after a failure.
- **Pins** can be set where the device is or in the middle of the map. The second needs no permission.

## Acceptance criteria

1. Members see the pins of their group on a map and in a list, add pins and delete their own. Suspended, too small and switched-off states are explained.
2. The list works without the map, and the map's provider learns nothing about the person.
3. A member shares for 15 minutes, 1 hour or 4 hours, after explicit consent, always sees that it goes on, and can stop on every page.
4. Members see others move, and nobody any more after a stop, a removal, the end of the session or a lost connection.
5. A refused permission, a lost answer and a double click are handled. (A device with a wrong clock gets an explanation, without a test.)
6. The pages fit a phone 360 pixels wide, and every control has a label and works with the keyboard.

## Packages

`maplibre-gl` draws the map in the browser. `ws` connects the server to the gateway's WebSocket, because Node's own client offers no
pings to notice a dead connection, and does not say why the gateway refused. None of them runs a script when it is installed. This list has everything that is new, or now also runs in
production.

| Package | Version | Licence |
| --- | --- | --- |
| @mapbox/jsonlint-lines-primitives | 2.0.3 | MIT |
| @mapbox/point-geometry | 1.1.0 | ISC |
| @mapbox/tiny-sdf | 2.3.0 | BSD-2-Clause |
| @mapbox/unitbezier | 1.0.0 | BSD-2-Clause |
| @mapbox/vector-tile | 3.0.0 | BSD-3-Clause |
| @maplibre/geojson-vt | 7.1.1 | ISC |
| @maplibre/maplibre-gl-style-spec | 27.7.0 | ISC |
| @maplibre/mlt | 1.6.1 | (MIT OR Apache-2.0) |
| @maplibre/vt-pbf | 4.3.5 | MIT |
| @types/geojson | 7946.0.16 | MIT |
| @types/react | 19.3.4 | MIT |
| @types/ws | 8.18.2 | MIT |
| bidi-js | 1.1.0 | MIT |
| csstype | 3.2.4 | MIT |
| earcut | 3.3.0 | ISC |
| gl-matrix | 3.4.4 | MIT |
| json-stringify-pretty-compact | 4.0.0 | MIT |
| kdbush | 4.1.0 | ISC |
| maplibre-gl | 6.23.1 | BSD-3-Clause |
| minimist | 1.2.8 | MIT |
| murmurhash-js | 1.0.0 | MIT |
| pbf | 5.2.1 | BSD-3-Clause |
| potpack | 2.1.0 | ISC |
| protocol-buffers-schema | 3.6.1 | MIT |
| quickselect | 3.0.0 | ISC |
| require-from-string | 2.0.2 | MIT |
| tinyqueue | 3.0.0 | ISC |
| ws | 8.23.4 | MIT |
| zustand | 5.1.1 | MIT |
