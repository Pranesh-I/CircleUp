# Status: feat/web-design (design step C)

From `design/ui-foundation` at 0e2e80c (PR #33). Status values: OPEN, DONE.

| Part | Status |
| --- | --- |
| The design on every existing web screen | DONE |
| "Change the end" of an event that has started | DONE |
| Task IDs in the screen lists of `docs/design/README.md` | DONE |

**The fakes do not prove that the real services work.** They follow the frozen OpenAPI document and the rules of the services as read from
their code. Nothing here has run against the real gateway.

## What changed

- **Look:** `globals.css` has the colours, sizes and font of the design. Cards are lines instead of boxes. A button that is busy has a dashed
  border instead of faded text. Fields and ordinary buttons have a border with enough contrast.
- **Navigation:** from 1024 px a sidebar with the open group, its pages and the other groups. Below that, tabs at the bottom, and the group's page
  leads to its pages.
- **Faces:** initials on a colour in the members, balances, shares, debts and live list, and large on the map. No profile picture is loaded.
- **Map:** people who would cover each other are one marker with their number. Pressing it leads to the list, which has always had everybody.
- **Rows** of events and expenses can be pressed as a whole.

## What is more than looks

- **One more request:** each full page load and each refresh asks for the person's groups (`GET /v1/groups`, up to 20) for the sidebar. If it
  fails, the page works and the sidebar shows "This group". After creating, joining or leaving a group the page is refreshed, so that the sidebar is right.
- **Change the end:** once an event has started, the form offers its end and time zone. Event allows both (`UpdateEvent`). The start, start action and
  reminders stay fixed. An end in the past is allowed by Event and ends the event for good: the form says so.
  Another time zone keeps the clock time of the end and the moment of the start.
- No new package. No new operation for the browser. The security policy is unchanged.

## Tests

- All existing browser tests pass with their checks as they were. One was renamed, because its name said that only title, place and description can change after the start.
- New: `unit/face.test.ts` (initials, colours, joined markers, same colours as the design), and browser tests for the end of a started event, the
  sidebar, and the joined marker.
- On 25 December 2026, on macOS with Node 24: `npm run verify` passed in full (contract, lint, unit, build with type check, browser tests in Chromium).
- Measured in Chromium on 18 pages, light and dark, 1280 and 360 px wide: no text under 4.5:1, nothing to press under 44 x 44, no page wider than the screen.
  The scroll hint that MapLibre lays over the map is not in this measurement. It is white on 75% black, at least 10:1 by calculation.
- Not tested: other browsers, a screen reader, a real phone, text at 200%.

## No task covers

- **Web:** "What is going on" on the group page (W3), notifications (W12), reporting (W13), sign out everywhere and delete account (W14).
- **Mobile:** invite people (M8), notifications (M20), what to be told about (M21), profile (M22), sign out everywhere and delete account (M23),
  reporting (M24). Planning events (M17) should be confirmed as a part of CU-130.
- **Administration:** organizations (A12, A13).

## Open

- A feature that is switched off keeps its menu item, and the page explains it. The design would hide it. That needs the rules on every page.
- `unit/live-stream.test.ts` ("ends when the gateway falls silent") once ran into its limit of 5 seconds while the build ran beside it. It normally needs 2
  seconds, and this branch does not touch the code. Its limit was not changed.
