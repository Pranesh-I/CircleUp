# Status: feat/web-required-gaps

Three gaps in the web app, from `feat/redesign-web` at aa68c5b, built on laptop 2. Status values: OPEN, DONE, BLOCKED. DONE means that the tests
passed **against the fakes**. Nothing here was run with the real services.

| Task | Status | What | Evidence (in `apps/web/tests`) |
| --- | --- | --- | --- |
| ADM-15 | DONE against the fakes | Report a member, a photo, an event or the group | `e2e/reports.spec.ts` |
| CAL-4 | DONE against the fakes | An incoming call rings on every page, with Accept and Decline | `e2e/incoming-call.spec.ts`, `unit/incoming-call.test.ts` |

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
