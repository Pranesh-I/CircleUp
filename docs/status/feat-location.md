# Location track: CU-067 to CU-074

Branch `feat/location`, from `release/v1.0.0` at 582987a, with the release of 24 December 2026 (db3c80a, Track A) merged in.

Status values: OPEN, DONE, BLOCKED. DONE means every criterion was met and its tests ran and passed. The tests use mTLS,
real PostgreSQL and real Redis with the users and limits of Compose. Group is a fake that answers with Group's own policy
and can be slow or down. Coordinates are synthetic. Tests are in `services/location-svc/tests` unless named otherwise.

| Task | Status | Evidence |
| --- | --- | --- |
| CU-067 | DONE | `test_models.py`: upgrade, downgrade, comparison with the models, one position per session |
| CU-068 | DONE | `test_sharing.py`, `test_pins.py`, `test_app.py` |
| CU-069 | DONE | `test_ingest.py` |
| CU-070 | DONE | `test_worker.py`; the worker in its own Compose project, see below |
| CU-071 | DONE | `test_live.py`, `gateway/tests/test_location_stream.py` |
| CU-072 | DONE | `test_revocation.py`, `gateway/tests/test_location_stream.py` |
| CU-073 | DONE | `test_consent.py`, `test_live.py` |
| CU-074 | DONE | `test_durability.py`: the real worker program, killed with SIGKILL before the commit and between commit and ACK |

**Five seconds.** Measured from the change in Group to the end of the stream and of the session, each below 5 s: member removed,
feature off, account suspended, age rule, Group stopped, every answer 0.9 s late, every answer too late, and a client that
neither reads nor hangs up. None of these uses `RevokeSharing` or RabbitMQ, so they also cover both being unavailable.

**Worker in Compose** (24 December 2026, temporary project and image, not repeated by CI): it starts with the profile `services`
and becomes healthy, stores a sample, is killed with SIGKILL while a sample is open and PostgreSQL is stopped, stores that
sample after its restart, stops with exit code 0, and logs no coordinate. CI only runs the worker program in
`test_durability.py`.

## How it works

- **A lease in the database.** Each session has `lease_until`: 3.0 s after the start of the last check in which Group
  allowed sharing. Every read, every accepted sample and the worker's transaction require a running lease, so sharing
  ends on time even if no task runs and no message arrives.
- **Streams.** Each viewer has a lease in the memory of the process that serves it. A position also disappears by that
  process's own clock when the sharer's lease or time ends.
- **Redis Pub/Sub carries IDs only.** Updates are read from PostgreSQL after the commit. A lost message costs at most
  half a second, because watched groups are also read twice a second.
- **`loc:latest:*` is not used.** One place fewer holds coordinates.
- **Live positions ask Group for `ACTION_LOCATION_SHARE`**, also for viewing. `ACTION_LOCATION_VIEW` is allowed in a
  PENDING or RESTRICTED group, for its existing pins; live positions need an ACTIVE group.
- **The worker does not call Group.** The lease in the database is Group's answer, at most 3 s old.
- **WebSocket:** `/v1/groups/{group_id}/location/live/stream`. Frames: `{"updated": {...}}`, `{"endedSessionId": "..."}`
  and, before the server closes, `{"error": {...}}`. Close code 1008 means refused, 1013 means try again.

## Chosen defaults

| Default | Value | Why |
| --- | --- | --- |
| Pins per member and group | 20 | Against abuse |
| Live streams per process | Three quarters of the RPC limit, 192 of 256 | Stopping and revoking always find a free call |
| Live streams per account and process | 8 | One member cannot take every place |
| Samples older than 45 minutes in the queue | Removed with a warning, even if never stored | After a long outage the one-hour rule comes first |
| Rewrite of Redis's file | Every 10 minutes | Together with the 45 minutes this stays below one hour |
| A second `StartSharing` in the same group | Stops the first session | One consent, one session |

## Limits

- Tests ran on one computer. The real Group and Location run together in `tests/e2e/wave2`. There is no load measurement (CU-162).
- The container health check only proves that Redis answers the worker, not that the worker makes progress.
- **5,000 users are not reached.** One process admits 192 live streams. The RPC limit, the memory and the number of
  instances must be decided with measurements (CU-162).
- If Location itself is down for more than about 3 seconds, active sharing ends, because no lease is renewed.
- While the worker or Redis is down, queued coordinates cannot be removed. They are removed when it is back.
- While PostgreSQL is down, stored positions cannot be deleted. They are hidden, and deleted when it is back.
- Nobody reads the queues `location-svc.group.rules_changed` and `location-svc.identity.account_deleted` yet, so
  their events collect there until a consumer exists. It needs a task.
- Deleting is not secure erasure: old row versions stay until PostgreSQL's next vacuum, and backups follow OPEN-12.
- Ended sessions stay as rows without coordinates. No retention period is decided for them.
- Browsers cannot set an `Authorization` header on a WebSocket, so the web app needs its server in between.
- An open WebSocket ends when the account is no longer active or signs out everywhere, not when its access token expires.

## For other tracks

- **Group (CU-056) and Identity (CU-062):** `RevokeSharing` works for a group, an account, or both, and is safe to repeat.
  A request that arrives hours late also ends a session that the member has started since. They can start again.
- **Group (CU-060):** Location does not consume `RulesChanged` yet. The lease gives the five seconds without it.
- **Shared documents to update:** docs/private-data-security.md and docs/compose-network-and-ports.md still say that the
  worker has a profile of its own.
- **Not built, no tracker task:** the `account_deleted` handler and its report (docs/domain-events.md).
