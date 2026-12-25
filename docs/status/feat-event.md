# Status: feat/event (Wave 3, Track B)

Tasks CU-095 to CU-099 and CU-106. Status values: OPEN, DONE, BLOCKED. DONE means every criterion was met and its tests ran
and passed. On 24 December 2026, with real PostgreSQL, Redis and object storage and on top of `release/v1.0.0` at `0852b6d`, all
151 tests of `services/event-svc` passed in the full suite. In that run two tests of other services failed because the computer
was busy: Group's `test_500_sessions_are_answered_well_within_a_second` (0.75 s, limit 0.5 s) and Media's
`test_everything_else_is_refused[empty]` (the image decoder's 10-second limit). Unchanged and run alone, both passed.

The commits per task were cut from the finished code. Only the finished code was tested; the commits in between were linted.

| Task | Status | Evidence (in `services/event-svc/tests`) |
| --- | --- | --- |
| CU-095 | DONE | `test_models.py`; the shared test in `packages/circleup-db` upgrades, downgrades and compares migration `0003` with the models |
| CU-096 | DONE | `test_events.py` |
| CU-097 | DONE | `test_rsvp.py` |
| CU-098 | DONE | `test_reminders.py`, `test_app.py` |
| CU-099 | DONE | `test_changes.py` |
| CU-106 | DONE | `test_events.py`, `test_rsvp.py`, `test_changes.py`; with the real Group in `test_with_group.py` |

## How it works

1. Every request asks Group's `Authorize` first. Event then checks "own" under a lock on the event's row. Only the creator and the
   group's owner change, cancel or trigger an event. In a pending or restricted group only cancelling is possible.
2. A change, its reminders and its messages are stored in one transaction. Messages and calls are timed jobs that are
   repeated with the same ID until Notification or Call accepts them or they expire.
3. The start time is an exact moment, stored with its IANA time zone. Clients show the local time from both.
4. A reminder checks the event again under a lock while it is being sent. A change waits for a reminder that is already on its
   way; after the change, the old reminder is never sent.
5. `CallOrNotify` replaces the automatic start and withdraws the reminders. It asks Call at once. If Call does not answer, the reply has an **empty
   `call_id`** and the stored request is repeated. Repeating with the same `Idempotency-Key` returns the call's ID.

## Decided by Pranesh on 24 December 2026

These close two open points of the [coverage report](../contract-coverage.md#values-to-set-before-their-wave).

- **Who receives reminders:** everyone who answered yes or maybe, and the creator unless they answered no.
- **An event should start a call, but its creator has left the group or deleted their account:** no call starts. The current
  members are notified instead.

## Values and choices to confirm

- **Limits:** title 200 characters, description 4000, place name 200, address 500; at most 5 reminders, 1 minute to 4 weeks
  before the start; start and end at most five years ahead.
- **Expiry:** a call for an event 5 minutes after its start or trigger, a message about a change 24 hours, "the event has
  started" 1 hour, a reminder at the start of the event.
- **The creator may not start calls** (calls switched off, or the age rules): the members are notified, as if the creator had left.
- **Automatic start in a pending or restricted group:** the event counts as started, and nobody is called or notified.
- **Time** includes the end time and the time zone, and **start action** includes audio or video.
- **After the start**, the start time, start action and reminders are fixed. The end time, time zone, place, title and description
  can change, answers are accepted, and the event can be cancelled, until its end time.
- **Without an end time** an event stays "started". An end time can be added or changed, but not removed: `UpdateEvent` keeps
  what a request leaves out, and has no way to say "none".
- **Answers of people who have left** are neither shown nor counted. They count again if the person comes back.

## Known limits

- **Notification and Call are fakes** in this service's tests. `tests/e2e/wave3` runs Event with the real ones and the real Group.
- **Finding the members after the creator has left:** `Authorize` names the members only to a member. Event asks for the people who
  answered and those who were members at the last change of the event. If all of them have left, nobody is notified.
- **An accepted reminder** is with Notification. If the event changes after that, Event cannot take it back.
- **If time zone rules change by law** after an event was created, its moment stays and its local time shifts.
- **Account deletion** has no tracker task here. Event does not handle `AccountDeleted` yet; the schema allows an event
  without its creator.
