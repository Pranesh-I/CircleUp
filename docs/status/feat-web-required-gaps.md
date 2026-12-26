# Status: feat/web-required-gaps

Three gaps in the web app, from `feat/redesign-web` at aa68c5b, built on laptop 2. Status values: OPEN, DONE, BLOCKED. DONE means that the tests
passed **against the fakes**. Nothing here was run with the real services.

| Task | Status | What | Evidence (in `apps/web/tests`) |
| --- | --- | --- | --- |
| ADM-15 | DONE against the fakes | Report a member, a photo, an event or the group | `e2e/reports.spec.ts` |
| CAL-4 | DONE against the fakes | An incoming call rings on every page, with Accept and Decline | `e2e/incoming-call.spec.ts`, `unit/incoming-call.test.ts` |
| MAP-8 | DONE against the fakes | Times in the viewer's own time zone | `e2e/time-zone.spec.ts`, `unit/format.test.ts` |

## How it works

### Reports (ADM-15)

- "Report" asks for a reason and, optionally, what happened. It says that administrators see who sent it, and that the group does not see it.
- It is not offered for oneself, for one's own photo or event, or to the owner for their own group.
- After a failure everything typed stays. A second press never sends a second report.

### Incoming calls (CAL-4)

- **How it knows:** every 2.5 seconds the page asks `GET /api/incoming-call`, a new route of the web server. That reads the unread notifications, as the phone app
  does, and then asks Call whether the call still rings for this person. So it stops within about 3 seconds after an answer or the end anywhere. The API was not changed.
- **It does not count as activity:** a forgotten session still ends after its idle time. When the session has ended, the page stops asking.
- **Accept** loads the call's own page, which then joins with the microphone on and the camera off. In a call that an event started both are off. Only
  Accept does that: a link to a call still shows "Join call" first.
- **It is a dialog above everything,** also above another open dialog. The keyboard focus is on no button, so somebody who is typing cannot answer by accident.
  Decline goes back to the text. Accept leaves the page, so text that was not sent is lost.
- **Nothing rings during a call,** or on the page of the same call, which has its own buttons.
- **A background tab** keeps asking, because the clock runs in a worker. The title of the tab says who calls.

Known limits:

- **Browsers allow sound only after one click or key on the page.** Until then the call rings silently.
- It rings only while CircleUp is open in the browser, and in every open tab at once.
- Each open tab sends one request every 2.5 seconds.

### Times (MAP-8)

- **`<Time at={...} />`** shows a moment on the viewer's own clock, everywhere. It takes the zone from `components/use-time-zone.ts`. The server cannot know the zone, so
  its page has UTC, and says so, until the browser takes over.
- **Photos** are put under the day of the viewer's zone.
- **Events** already showed the time of the place and, if it differs, "Your time". That did not change.

Known limits:

- **The date of an expense stays as it was entered.** It is a day and not a moment, kept as noon in UTC. Without a date, "today" is still the day in UTC.
- "Browse by month" of the events still counts months in UTC.

## With `feat/web-photo-delete`

Both branches change the open photo in `photos/gallery.tsx`, so expect a small conflict there. Keep both buttons, and one of the two identical `onClose` lines.

## Checks, 26 December 2026

- `npm run verify` on the laptop with all three features: contract, lint, unit and build passed, and 137 of 138 browser tests. The other one found that somebody who had
  not registered yet got refused requests. After the fix lint, unit and build passed again, with the 27 browser tests of invitations, sign-up, sessions and
  incoming calls. The full set was not repeated after that.
- **NOT RUN:** with the real services, in another browser than Chromium, with a screen reader, with a real microphone.
