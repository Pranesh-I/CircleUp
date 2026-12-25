# Status: feat/web-events (Wave 4, Track D, PR 3)

Task CU-116, with `release/v1.0.0` at 29182f0 merged in (CU-115 is in it as PR #28). Status values: OPEN, DONE, BLOCKED. DONE means every criterion below was met and
its tests ran and passed **against the fakes**. The criteria were written for this track, because the repository defines none per task.
They derive from the [business rules](../requirements/business-rules-v1.md), the [API contracts](../api-contracts.md), the
[status file of Event](feat-event.md) and its code.

**The fakes do not prove that the real services work.** They check every request and response against the frozen OpenAPI document and
follow the rules of Event as read from its code. Nothing here has run against the real gateway, Event, Notification or Call. The
coordination chat tests that later.

| Task | Status | Evidence (in `apps/web/tests`) |
| --- | --- | --- |
| CU-116 | DONE | `e2e/events.spec.ts`, `unit/event-time.test.ts` |

On 25 December 2026, after that merge, on macOS with Node 24: `npm run verify` passed in full (contract, lint, unit, build with type check, browser
tests in Chromium). Other browsers, screen readers and real phones were not tested.

## Needs a decision or a look

- **The web app offers no calls yet,** because the screens to join one are missing (CU-117). An event planned here notifies everybody. A
  call that another app has planned is shown and kept, and can be changed to a notification. CU-117 switches the choices on with
  `HAS_CALLS` in `events/status.ts`, and brings back the tests of starting a call.
- **The end time after the start.** Event's status file says that the time is fixed once an event has started. Its code still accepts a new
  end time and time zone then (`BEFORE_START` in `service.py`). The web app follows the status file and does not offer it. So an
  event without an end stays "Started" until somebody cancels it.
- **Older events are shown by month,** because the API lists only the earliest first. "Everything before today, the latest first" would
  need a change of the API.

## How it works

- **The form is locked until the page's JavaScript runs,** as the one for expenses. Before, a time zone or a reminder chosen too early was
  shown, but not saved.
- **Time zones.** The form starts with the device's zone. Times are entered and shown in the event's zone, and also in the reader's if
  that differs. A time that the clocks skip is refused. Of two equal times, when clocks go back, the first is used.
- **A change sends only what is different.** Times that were not touched keep their exact moment. A cleared end is explained in the form,
  because Event would silently keep the old one.
- **A map position** set by another app is kept, until the place or its address changes. The web app shows it as numbers, and no map
  service learns about it. Choosing a position belongs to CU-111.
- **"Coming up" begins 24 hours ago,** so that events that are going on are included. Older ones that still go on are under their month.
- **After "Notify everybody"** on an event that had started already, the button works again after a reload.

## Acceptance criteria

1. Members see what is coming up and older events by month, in pages. Empty, suspended and switched-off states are explained.
2. A member plans an event with title, time, zone, place, description, reminders and what happens at the start. Errors are shown at the field.
3. The creator and the group's owner change it. A set end can be changed, not removed. After the start, time, start action and reminders
   are fixed. A change made elsewhere in the meantime is not overwritten.
4. Every member answers yes, maybe or no and can change it. Everybody sees who answered what, without people who have left.
5. The creator and the owner notify everybody or cancel, each after a question. In a group with too few members only
   cancelling is possible.
6. A lost answer or a double click never plans an event or notifies twice.
7. The pages fit a phone 360 pixels wide, and every control has a label.
