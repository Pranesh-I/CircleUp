# Status: feat/notification (Wave 3, Track A)

Tasks CU-091 to CU-094 and CU-107, on top of `release/v1.0.0` at 4bd6d5b. Status values: OPEN, DONE, BLOCKED. DONE means every
criterion was met and its tests ran and passed. The tests use mTLS and real PostgreSQL. Group, Identity and the three providers are
fakes. `test_with_event.py` uses the real sending code of Event.

| Task | Status | Evidence (in `services/notification-svc/tests`) |
| --- | --- | --- |
| CU-091 | DONE | `test_models.py`, `test_app.py`, `test_inbox.py`; the shared test in `packages/circleup-db` upgrades, downgrades and compares migration `0003` with the models |
| CU-092 | DONE | `test_accept.py`, `test_delivery.py`, `test_inbox.py`; `gateway/tests/test_notification_stream.py` |
| CU-093 | BLOCKED: no email or SMS provider account. Everything up to the provider is built and tested | `test_accept.py`, `test_delivery.py`, with fake providers |
| CU-094 | OPEN: the provider for Android (Firebase, `fcm.py`) is built and tested against a fake of Google. Missing: the key, and a push to a real phone. iOS has no provider | `test_delivery.py`, `test_fcm.py` |
| CU-107 | DONE | `test_delivery.py`, `test_accept.py`, `test_with_event.py` |

## What is blocked

Email and SMS have no provider, and push is off without the key of a Firebase service account. Until the running service has that
key, **no email, SMS or push message leaves CircleUp**.
Notifications still appear in the app's list and live stream. Until there is a provider:

- `SendDirectMessage` answers `UNAVAILABLE`, so invitations and verification codes still cannot be sent. Nothing is stored, and the
  caller keeps its request.
- A push, email or SMS delivery of a notification ends as `FAILED` with `NO_PROVIDER`, and is not sent later.

To turn on push: give the service the key as a secret file and name it in `CIRCLEUP_FCM_KEY_FILE`. A key that cannot be used stops the
service at the start. In Compose, `infra/compose/push.yaml` does this; its first lines say where the key belongs.

To unblock email and SMS: choose the providers, create the accounts, and give the credentials as secret files. Each provider is then
one class with one method (`providers.py`).

## How it works

1. **Accepting.** `SendNotification` stores one row for each account, with its job, before it answers. The database allows each
   deduplication ID once for each account, so repeats are ignored, also simultaneous ones.
2. **Into the list.** A job checks that the notification has not expired and that the person may still see the group. Only then does
   it appear in the app, and the deliveries over other channels start.
3. **Every attempt checks again:** expiry, membership, the person's preferences, and the verified address or registered device. If
   Group or Identity does not answer, nothing is delivered and the attempt is repeated later.
4. **Retries** follow after 5, 10, 20 seconds and so on, at most an hour apart. They stop at the expiry time, or 24 hours after the
   request. A permanent refusal is not retried. A push token that the provider no longer knows is deleted.
5. **Delivery status** is stored for each channel and device: state, number of attempts, a short error category and the provider's
   reference.
6. **Privacy.** The texts are general and name no person or group. The address, code or token of a direct message is erased when its
   delivery ends. Logs hold IDs, channels and error categories only.
7. **Live stream.** `/v1/me/notifications/stream` sends new notifications. The app reads the list after connecting, and may see one
   twice with the same ID.

### Known limits

- If the service stops between sending a message and storing the result, the message is sent again. Both attempts have the same
  delivery ID, which a provider can use to drop the second one, where it supports that.
- A notification without a group is not checked against the state of the account, so a suspended account could still receive it by
  push. Email and SMS are not affected: Identity gives addresses of active accounts only.

## Decision by Pranesh, 24 December 2026

- **Only push is on by default**, besides the list in the app. Email and SMS are off until the person switches them on. Invitations
  and verification codes always go to their address.

## Choices, confirmed on 25 December 2026

- A kind that the person has muted still appears in the app's list, but is not sent anywhere.
- Incoming and ended calls are never sent by email or SMS.
- An expired notification disappears from the list.
- Email and SMS go to the oldest verified address of that type.
- An account keeps at most 20 devices. The one seen longest ago is forgotten first.

## Open points

- **Account deletion** has no tracker task. Notification does not yet delete a person's notifications, devices and preferences.
- **Retention:** notifications and delivery records are kept for ever until the period is decided.
- The web app has no pages for notifications.

## Checks on 25 December 2026

- **Full suite, with Redis and storage, on c2a78ba:** every target passed except Media. That includes all 100 Notification tests,
  the gateway and the migration tests. Afterwards only the web app and status files changed.
- **Media:** 3 of 246 tests failed, because checking an image took more than its limit of 10 seconds. Run again alone, 3 other tests
  failed for the same reason. This branch changes nothing in Media or the shared packages.
  - **Cause:** the tests on this computer read the source files through the Windows mount. Each image check starts a new Python
    process, which took 5 to 7 seconds that way, and 0.25 seconds with the same files inside the container.
  - **Result:** with the repository copied into the test container, and the same runner, tests and limits, all 246 passed.
- **Contracts, secrets, deps, lint, types:** passed.
