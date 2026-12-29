# Status: fix/local-call-address

No task of its own. It belongs to CU-100 (LiveKit) and CU-117 (calls on the web), whose status it does not change.

| Work | Status |
| --- | --- |
| Calls on a computer whose antivirus replaces LiveKit's certificate | DONE, not yet on the running stack |

## Checks, 25 December 2026

- `call-svc`: 134 of 135 tests passed in the full run. `test_leases_of_more_seats_than_one_question_may_hold_are_renewed_in_time`, a timing test,
  failed while an Android build ran on the same computer. It passed in a second run (0.86 s, limit 2 s). This change does not touch its code.
- Lint, types, secrets and the Compose configuration passed. The suites of the other services ran in CI only.
- A call between two participants in one Chrome, with a test camera and microphone, over `ws://localhost:7442` with AVG running: connected in 1.4 s,
  sound and video arrived. It used a separate Compose project with LiveKit only, without Call, the gateway and the web app.
- Port 7442 answers 404 for the room API and for `/`.

## Open

- A call through the whole stack, and from a phone on a USB cable.
