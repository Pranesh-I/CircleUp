# Status: feat/call (Wave 3, Track C)

Tasks CU-100 to CU-105, CU-108 and CU-109. Status values: OPEN, DONE, BLOCKED. DONE means every criterion was met and its
tests ran and passed.

| Task | Status | Evidence (in `services/call-svc/tests`) |
| --- | --- | --- |
| CU-100 | OPEN | The LiveKit check below passed, within the limits listed there. Approved on 25 December. Open until CI is green |
| CU-101 | DONE | `test_models.py` |
| CU-102 | DONE | `test_calls.py`, `test_races.py`, `test_livekit_rooms.py` |
| CU-103 | DONE | `test_ringing.py`; `test_with_notification.py` with the real Notification service |
| CU-104 | DONE | `test_webhooks.py`, `gateway/tests/test_call_webhook.py` |
| CU-105 | DONE | `test_lifecycle.py`, `test_revocation.py` |
| CU-108 | DONE | `test_races.py`, `test_calls.py` |
| CU-109 | DONE | `test_webhooks.py`, `test_revocation.py`, `test_lifecycle.py` |

## Test runs (25 December 2026)

On `8fa4bde`, which contains `release/v1.0.0` at `4bd6d5b`, with the test files that were committed unchanged right afterwards
as `52bc153` and `d994178`. Every target that has tests passed. A first attempt with all targets at once was stopped by a memory
guard after 63 seconds, without results. The suite then ran in batches, two targets at a time.

| Target | Passed |
| --- | --- |
| `services/call-svc`, `gateway` | 124, 65 |
| `services/group-svc`, `identity-svc`, `event-svc`, `expense-svc`, `location-svc` | 283, 160, 151, 115, 101 |
| `services/media-svc` | 246, with the repository copied into the test container. Through the Windows mount its 10-second limit is known to be too short |
| `packages/*`, `tests/contract` | grpc 152, proto 136, events 46, db 45, contract 7 |
| `services/notification-svc` | No tests on this branch, so the runner reports "FAIL" for the empty folder. They come with PR 26 |

After merging `release/v1.0.0` at `54cecf3`, with Notification, as `cbd8f18`, these ran again and passed: `call-svc` 128 with
the new `test_with_notification.py` (committed unchanged as `9d0fb3d`), `notification-svc` 100, `gateway` 71, and
`packages/circleup-db` 45 with the shared migration test. The other results above are from `8fa4bde`.

Measured on this computer on 24 December in three runs, with 126 calls of 8 people for the first and last row:

| What | Seconds | Limit |
| --- | --- | --- |
| Cutting 126 calls | 0.44 to 0.89 | 1.5 |
| `RevokeParticipants` until the person is out | 0.07 to 0.08 | 5 |
| `RulesChanged` until the person is out | 0.09 to 0.11 | 1.5 |
| Renewing 1,008 leases | 0.69 to 1.13 | 2 |

## LiveKit check (24 and 25 December 2026)

With the Compose change of CU-100, in a separate throwaway project with its own keys, on 127.0.0.1 only. The final image is
`sha256:b1c4149bbf88`. The checks without a date ran on 24 December with an earlier image: the same pinned sources, with the
health check program added on top.

| Checked | Result |
| --- | --- |
| Scan of the official image v1.14.1 | FAILED: 12 HIGH, all fixable. So `infra/livekit/Dockerfile` builds the same release |
| Final image: complete build by Compose with no image present, healthy, no pull attempt (25 December) | Passed, in 342 seconds; 32 MB |
| Final image: scan (25 December) | No finding in its 3 parts, also without `--ignore-unfixed` |
| Final image: sound directly over UDP, from another container (25 December) | Passed |
| Final image: sound through TURN over TLS, certificate verified, from another container (25 December) | Passed; refused without our CA |
| No root, read-only, no capabilities (the edge has one), healthy | Passed |
| TLS signalling and room API; internal ports closed | Passed |
| Removed, renewed and old tokens refused; webhooks signed | Passed |
| Sound over UDP, from this computer | Passed; only ports 50000-50099 used |
| Sound sent over TCP 7881 only, through this computer's published port | Passed 3 of 3, with aiortc in a container |
| The same with LiveKit's Python client | FAILED on this computer and from a container; that client never connects over TCP only |
| Sound through TURN over UDP, and over TLS with the certificate verified | Passed from another container; without our CA it is refused |
| Sound through TURN, from this computer | FAILED: the client does not use a relay on 127.0.0.1. A limit of development |
| The relay reaches no internal port and no other container (UDP packets) | Passed |
| Restart of LiveKit and of the edge | Passed: reachable again after 2.5 and 2.8 seconds |
| No secret or token in logs or `docker inspect`; existing secrets unchanged | Passed |

LiveKit announces port 443 for TURN over TLS, so a deployment must forward 443 to 5349. The check did that too.

Limits and notes of CU-100:

- No browser and no phone was tested.
- TCP only was checked in the sending direction, and it does not work with LiveKit's Python client.
- An app on this computer cannot use the relay on this computer's own loopback.
- An existing stack needs `node scripts/infra/bootstrap-secrets.mjs` once before its next start, because
  `infra/pki/identities.json` gains `livekit`.
- CI: the build took 7.5 minutes here. `compose-build-and-scan` took 3 minutes on the last pull request and may take 25, so
  about 11 minutes are expected. There is no cache.
- Compose builds `circleup/livekit:dev` and never asks Docker Hub for it (`pull_policy`), tested with a small stand-in image.

## How it works

1. **Seats.** A call has numbered seats, at most 8. PostgreSQL allows one holder per number, and whoever joins, leaves or
   removes locks the call first. A seat is free again only when LiveKit has confirmed that its holder is out.
2. **Tokens.** `JoinCall` asks Group, reserves a seat, and signs a token for one identity (account and seat), one room and
   30 seconds: microphone, and camera in video calls. No data messages, screen sharing or administration. An identity is
   never used twice; after a removal LiveKit refuses its tokens, also those that LiveKit renewed itself.
3. **Leases.** As in Location: 3 seconds from the start of the last good check, renewed every second. Each round asks Group about
   all seats, and once per call for the current limits. A seat without an answer ends.
4. **Removal.** The database decides, LiveKit follows. Two tries of 0.5 seconds, then the room is closed, the call ends and
   an `ALERT` is logged; closing is repeated until LiveKit confirms it. Once a second, everybody in a room without an open seat is
   thrown out, and rooms without an open call are closed.
5. **Webhooks** only cause Call to look at the room. A late or repeated webhook can therefore bring nothing back.
6. **Ringing** is a job that is stored with the call. It is repeated with the same ID until Notification accepts it.

## Rules chosen here

- A group has one open call. `StartCall` during a call returns it. An event during a call rings those who are not in it.
- A call becomes active when somebody other than its starter joins; a call of an event, when anybody joins.
- A call ends when the last person leaves, when everybody declined, or when nobody answered in time. A call of an event
  stays open while it rings.
- Only the person who started a call and the group owner can end it for everybody. Without Group, only the first can.
- When a group lowers its limit, the people who joined last leave. Of two who joined at the same moment, the higher account ID.

## Choices to confirm

- **Ring time:** 45 seconds, from 10 to 120 with `CIRCLEUP_CALL_RING_SECONDS`.
- **Unused seat:** free again after 35 seconds. **Lost connection:** the seat is kept for 10 seconds.
- **"Call ended"** goes to people who had not answered, and is dropped after a minute.

## Notes for the other tracks

- **Event:** call `StartEventCall` with a `trigger_id` that is the same for every retry. The answer is the call, also when it has
  ended meanwhile. Nobody is seated and nothing is switched on.
- **Notification:** Call sends `INCOMING_CALL` and `CALL_ENDED` with `group_id`, `call_id`, `call_kind` and, for events,
  `event_id`.
- **Apps:** join again after a lost connection of more than 10 seconds. The person's account ID is the part of the LiveKit
  identity before the last underscore. An `UNAVAILABLE` from `JoinCall` may be retried.

## Open points

- **Call itself down:** nobody then ends LiveKit's connections until Call is back. The limit of five seconds holds only while
  at least one Call process runs.
- **LiveKit's API down while its media still flows:** Call can only repeat the removal and raise the alert.
- **LiveKit forgets revoked tokens when it restarts.** Its rooms are gone then too, and only Call opens rooms.
- **Load:** each second, one question to Group per call for its limits, and one to LiveKit per room. `AuthorizeSessions` could
  return the limits as well; that is a change to the protobufs. Measure with CU-162.
- **Deleted accounts:** Call does not handle `account_deleted` yet. No tracker task covers it.
- **Event** and Call have not run together either. `test_ringing.py` sends the request exactly as Event does, with its 3 seconds
  per try. Group is asked again on every repeat: if an answer was lost and the person then loses the right to start calls, the
  repeat is refused although the group was rung.
