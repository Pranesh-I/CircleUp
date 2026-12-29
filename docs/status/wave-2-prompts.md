# Wave 2 prompts

**Do not start before Pranesh authorizes Wave 2.** Final version of 23 December 2026, for `release/v1.0.0` at `583778c` or later. That
commit has the Gate and all prerequisites: PR #14 (CU-053), #15 (object storage, test backends) and #16 (contact matching,
migration generator, token revocation). Upgrade the development stack first ([runbook](../runbooks/upgrade-before-wave-2.md)).
Each prompt below is for its own Claude Code chat. Task names are copied from the tracker, which has no acceptance
criteria; those come from the [implementation requirements](../requirements/implementation-requirements.md) and the
[business rules](../requirements/business-rules-v1.md).

## Decided

| # | Question | Needed for | Answer |
| --- | --- | --- | --- |
| 1 | How does Group learn that an email or phone address belongs to the caller? The contract offered no way | CU-054 | **Done**: `GetContactReference` and `GetMyContactReferences`, see [contact references](../identity.md#contact-references) |
| 2 | Location has no Redis password or address in Compose, and `location-worker` is not a Compose service | CU-069 to CU-072, CU-074 | **Done with CU-053**, see [what Location must do](../private-data-security.md#what-location-must-do) |
| 3 | Media has no S3 settings or emulator in Compose, and there are no S3 credentials | CU-077, CU-078, CU-084 | **Done locally** in [feat-local-object-storage.md](feat-local-object-storage.md), see [what Media must do](../local-object-storage.md#what-media-must-do). The real S3 bucket and its IAM role stay open |
| 4 | **CU-053** (private data TLS and ACLs, service secrets, negative access tests) is in neither the Gate nor a Wave 2 track. Redis had one shared password and no TLS | Security of Track B | **Decided: before Wave 2.** See [feat-private-data-security.md](feat-private-data-security.md) |
| 5 | Invitation lifetime 7 days, contact code 10 minutes | CU-055 | **Confirmed**; both are the defaults |
| 6 | How long to keep idempotency keys, sent events and finished jobs | All | Provisional: 30 days for keys and finished jobs, 40 for sent events. **Do not switch on deletion** until privacy, account deletion and retries are checked |

## Between the tracks

- **Group (A) calls Location (B) and Call (Wave 3).** `RevokeSharing` and `RevokeParticipants` answer `UNIMPLEMENTED` until
  those are built. A stores each request as a timed job (`Jobs`, CU-052), tests against fakes, and the job stays until it succeeds.
- **Location (B) and Media (C) call Group's `Authorize`**, which exists. B also needs `AuthorizeSessions`, which exists.
  C needs `AuthorizeReportedPhoto` from CU-064 (A): build against a fake until A is merged.
- **Group publishes `RulesChanged`** (CU-060) and Location consumes it (CU-072). The event contract exists.
- **Notification is Wave 3** (CU-092). A stores the request as a timed job and uses a fake.
- **Account deletion** (`DeleteMyAccount`) has no task in the tracker. Each track still builds its service's part:
  the `account_deleted` handler and the `AccountDataErased` report. That is not a tracker task either, so ask before doing it.
- **Migrations:** each track adds them only to its own service. Group's next number is `0005`; Location's, Media's and
  Identity's follow their newest file. `scripts/db/new-revision.mjs` writes them and lists the changes: [review them](../database-migrations.md#change-the-schema).
- **Changes that will need approval:** B asks for one line in Compose at CU-070 (`location-worker` gets the profile `services`). C asks for the web
  app's Content-Security-Policy when the first photo screen is built.
- **Image names are shared on this computer.** `circleup/<service>:dev` belongs to the development stack. A track that builds images
  locally uses other names; otherwise CI does it (`verify-service-images.mjs`, `verify-stack.mjs`).
- **B and C reuse the Wave 1 clones.** On 23 December 2026 `C:\circleup2` stood on `feat/group` and `C:\circleup3` on `feat/web`, both
  merged, pushed and without changes. Keep those branches. Run `node scripts/infra/bootstrap-secrets.mjs` there after the switch: it adds the
  new files and keeps the old ones. Each folder's new secrets fit only its own Compose project.
- **The development stack runs from `C:\circleup1`** (Compose project `circleup`, with its data). Switching the branch
  there does not change running containers, but `up`, `build` and `down` in that folder do. No track runs them for the project `circleup`.
- **One computer:** 24 GB of memory is nearly full. Only one chat at a time runs a full suite or a Compose stack.
- **Merge order:** A, then B, then C. Each updates its branch from `release/v1.0.0` before its PR.

## Using CU-051 and CU-052

No service uses this code yet. What each service must do:

| To use | The service must |
| --- | --- |
| Idempotency keys (CU-051) | Add `IdempotencyKeys(Base.metadata)` to `models.py` and the `idempotency_key` table in its next migration ([text](../api-contracts.md#use-it-in-a-service)). Check permission first, then call `run` inside the transaction. Not for responses with a secret. Call `forget` in its account deletion |
| Timed jobs (CU-052) | Add `Jobs(Base.metadata)` to `models.py` and the `job` table in its next migration ([text](../domain-events.md#timed-jobs)). Pass a `JobRunner` to `event_workers`. Send `job.job_id` as the idempotency key of a call to another service |
| Events | Start `event_workers` in its lifespan. **Today only Identity does.** Without it the service sends and receives nothing. Group must start it, with a handler for `audit_recorded`, before audit entries appear (CU-061) |
| Cleanup of sent events | Pass `keep_sent_events` once the period is decided |

**Failed-event monitoring.** `node scripts/infra/dead-letters.mjs` lists the dead-letter queues and exits with 1 if one has
messages. Until CU-153 connects it to monitoring, nothing runs it by itself: each track runs it after testing with the broker,
and whoever operates the system runs it regularly. It does not see a message that waits in an ordinary queue because no
service reads it. Fix the cause before `--resend`. A job that has failed six times logs an error with its name and ID each time.

First users: CU-056 and CU-062 (jobs), CU-081 and CU-082 (jobs), CU-085 and CU-089 (keys), CU-098 and CU-099 (jobs).

## Track A: `C:\circleup1`, `feat/group-rules`

```text
CircleUp, Wave 2, Track A: CU-054 to CU-066 (Group administration, rules, moderation).
Folder: C:\circleup1. Branch: feat/group-rules, created from the latest origin/release/v1.0.0. It must contain commit 583778c; stop if it does not.

Read CLAUDE.md, docs/requirements/implementation-requirements.md, docs/requirements/business-rules-v1.md,
docs/contract-coverage.md (role table), docs/domain-events.md (timed jobs), docs/api-contracts.md (idempotency keys),
docs/identity.md (Contact references), docs/database-migrations.md, docs/status/feat-group.md, docs/status/feat-identity.md and
docs/status/wave-2-prompts.md.

Tasks, in order, one commit each, message starting with the ID:
CU-054 Group: bind email/phone invites to verified recipient and request notification
CU-055 Group: implement revoke/resend invitation and expiry checks
CU-056 Group: implement remove member and leave group with revision updates
CU-057 Group: implement ownership transfer and last-owner guard
CU-058 Group rules: implement global, region and organization revision storage
CU-059 Group rules: compose effective age/size, feature, quota and call limits
CU-060 Group rules: validate conflicts and commit audited revisions using version checks
CU-061 Admin APIs: authorize scope and update rules with immutable audit history
CU-062 Identity admin: implement scoped account suspension/reactivation
CU-063 Group moderation: store group/content/user reports and status transitions
CU-064 Group moderation: implement scoped review, report resolution and audit
CU-065 Group: test invite replay, concurrent joins, under-minimum and last owner rules
CU-066 Group rules: test strict scope composition, stale revision and cross-org denial

Already there: rule storage and composition (services/group-svc/src/group_svc/rule_store.py), RemoveMember without
revocation, SuspendAccount and ReinstateAccount without revocation. Check what exists, then build only what is missing.

Your folders: services/group-svc, services/identity-svc (only for CU-054 and CU-062), docs/status/feat-group-rules.md.

Acceptance criteria:
- CU-054: an invitation sent to an address can be seen, accepted and declined only by an account that has verified that
  address. The notification request commits with the invitation and is retried until accepted. Use GetContactReference and
  GetMyContactReferences as in docs/identity.md (Contact references), and test Group's duties there:
  a limit on addressed invitations per person and per group, checked before Identity is asked and safe with simultaneous requests
  (RESOURCE_EXHAUSTED); the same answer for somebody else's, a withdrawn and an unknown invitation; an answer to the inviter that
  never tells whether the address has an account; only a masked hint is kept once the notification is accepted; no address or
  reference in logs, events or errors. If Identity cannot answer, refuse. GetDeliveryContacts stays closed to Group.
- CU-055: 7 days, as decided. Resending means withdrawing and creating again. Only the owner lists, withdraws and resends. A withdrawn, replaced, used or expired invitation never admits anyone.
- CU-056: the revocation requests are stored in the same transaction as the removal or leaving, repeated until they
  succeed and resumed after a restart. Use Jobs from circleup_events; the first attempt is immediate. Leaving always works.
- CU-057: transfer is atomic, and an open group always has exactly one owner. An owner transfers before leaving. A group closes only
  when the owner is its last member, and closing keeps debts. After an account deletion the longest-standing eligible
  member becomes owner, on a tie the lower account ID; if there is none the group closes; if Identity is down the decision waits.
- CU-058 to CU-060: highest minimum, lowest maximum, a feature is on only if no scope denies it. An organization cannot
  lower the global minimum age. Contradictory ranges are refused and the earlier revision stays. A stale version is refused with
  STALE_VERSION. The immutable revision, its audit entry and the RulesChanged event commit together. The next decision uses the new rules.
- CU-061: platform administrators edit global and regional rules, organization administrators only their own
  organization's, always with a reason. Audit entries cannot be changed and are visible only in scope.
- CU-062: only platform administrators suspend. Suspension stores its revocation requests like CU-056.
- CU-063, CU-064: categories, statuses and scopes as in the business rules. A closed report cannot be reopened. If the
  audit entry cannot be stored, the action does not happen. Audit entries of an owner's action are visible to that group's organization administrators.
- CU-065, CU-066: tests for replay, simultaneous joins to the last seat, under-minimum states, last owner, every scope
  combination, stale revisions and refusals across organizations, on the real PostgreSQL.

Dependencies: Location and Call do not implement RevokeSharing and RevokeParticipants yet, and Notification does not deliver. Use fakes.
The CU-062 migration for the job table belongs to identity-svc, the one for CU-056 to group-svc (docs/domain-events.md has it).

Rules: Work only on these tasks and folders. Protobufs, gateway OpenAPI, Compose, packages/, scripts/ and CI are frozen: stop and
ask me. Do not edit the Excel tracker. No secrets, certificates or personal data in commits. A task is DONE only when its criteria are
met and its tests ran and passed; otherwise OPEN or BLOCKED with the reason. Run targeted tests once per change
(node scripts/test/run.mjs services/group-svc) and the full suite, lint, types, contracts, secrets and deps once before the PR.
Do not run docker compose for the project "circleup", and do not build images named circleup/<service>:dev: the development stack and
its data run from this folder. CI builds the images.
Never print apps/web/.env.local. Only one chat runs a heavy suite at a time: ask the others first.
Do not weaken tests, limits or security checks. Push and open a PR to release/v1.0.0 after each small group of tasks.
Never merge, force-push or delete branches. Say your plan in a few sentences, then start.
```

## Track B: `C:\circleup2`, `feat/location`

```text
CircleUp, Wave 2, Track B: CU-067 to CU-074 (Location).
Folder: C:\circleup2 (an existing clone: fetch first, stop if it has uncommitted changes, and keep its old branches). Branch: feat/location, created from the latest origin/release/v1.0.0. It must contain commit 583778c; stop if it does not.

Read CLAUDE.md, docs/requirements/implementation-requirements.md, docs/requirements/business-rules-v1.md (Location lifecycle,
five-second revocation budget), docs/contract-coverage.md (role table), docs/adr/README.md (ADR-004, 010, 011, 013),
docs/private-data-security.md, docs/database-migrations.md, docs/domain-events.md, docs/gateway.md, proto/circleup/location/v1/location.proto and docs/status/wave-2-prompts.md.

Tasks, in order, one commit each, message starting with the ID:
CU-067 Location: create consent session, one-time pin and latest-position schema; migrate
CU-068 Location: implement begin, duration/expiry, stop-sharing and one-time pin APIs
CU-069 Location: admit authorized coordinate events to Redis Streams; enforce consent and dedupe
CU-070 Location worker: claim/retry and order updates; commit PostgreSQL before stream ACK
CU-071 Location: authorize gateway WebSocket subscriptions; publish committed updates via Redis Pub/Sub
CU-072 Location: recheck consent, revoke subscribers and clean up expired sessions
CU-073 Location: test consent stop, unauthorized subscription, replay and out-of-order points
CU-074 Location: test worker reclaim and Redis-to-SQL durability evidence

Your folders: services/location-svc, gateway/src/circleup_gateway/routers/location.py and its tests, docs/status/feat-location.md.

Acceptance criteria:
- CU-067: consent per session; only the latest position is stored, no history. Migration upgrades, downgrades and matches the models.
- CU-068: sessions of 15 minutes, 1 hour or 4 hours, never longer. Pins expire after 24 hours; only their creator deletes one.
  Stopping always works, also when Group is down. Starting is refused when permission cannot be confirmed.
- CU-069, CU-070: Redis Streams, then the worker, then PostgreSQL, then XACK. A queued receipt is not a success claim.
  A replayed or older point never replaces a newer one. A stopped or expired session is never revived by queued points.
- CU-071: the gateway stays off data_net and receives updates over gRPC (ADR-011). Redis Pub/Sub is used only inside
  Location. Only current members of an active group with the feature enabled receive positions. A reconnect reads the stored state.
- CU-072: leases for sharing and for viewers: at most 3.0 s after the START of the last successful check, renewed every 1.0 s with
  a 1.0 s timeout, access cut within 1.5 s. In total at most 5 s, measured at the server from the commit, also with RabbitMQ stopped,
  RevokeSharing blocked, Group stopped, a slow network, and a client that ignores everything. Raw
  coordinates leave the database, streams and caches within 1 hour of stop or expiry. No coordinates in logs.
- CU-073, CU-074: tests for each case in the task names, with real PostgreSQL and Redis, including a worker killed between commit and ACK.

Dependencies: Group's Authorize and AuthorizeSessions exist. RulesChanged is published only after CU-060 (Track A);
the lease must give the guarantee without it. Compose has the Redis settings and the location-worker service (CU-053).
Use location_svc.redis_client, and follow docs/private-data-security.md, section "What Location must do": it has the keys, the
transaction for accepting a sample, trimming and the file rewrite. The Redis users refuse everything else. The worker uses the
certificate location-worker, the database role location_svc_app and the Redis user location-worker, and has no RabbitMQ access.
Deleting expired locations and pins is an approved rule and must be built. It does not switch on cleanup of idempotency keys, events or jobs.
CU-070 needs one line in Compose (the worker's profile): prepare it, ask me, and report CU-070 as open until it is approved.

Rules: Work only on these tasks and folders. Protobufs, gateway OpenAPI, Compose, packages/, scripts/ and CI are frozen: stop and
ask me. Do not edit the Excel tracker. No secrets, certificates or personal data in commits; use synthetic coordinates. A task is DONE
only when its criteria are met and its tests ran and passed; otherwise OPEN or BLOCKED with the reason. Run targeted tests once per change
(node scripts/test/run.mjs --with redis services/location-svc) and the full suite, lint, types, contracts, secrets and deps once before the PR.
Use your own Compose project, never "circleup", and never build images named circleup/<service>:dev on this computer: the running
development stack uses those names. CI builds them. Only one chat runs a heavy suite at a time: ask the others first.
Do not weaken tests, limits or security checks. Push and open a PR to release/v1.0.0 after each small group of tasks.
Never merge, force-push or delete branches. Say your plan in a few sentences, then start.
```

## Track C: `C:\circleup3`, `feat/media`

```text
CircleUp, Wave 2, Track C: CU-075 to CU-084 (Media).
Folder: C:\circleup3 (an existing clone: fetch first, stop if it has uncommitted changes, and keep its old branches). Branch: feat/media, created from the latest origin/release/v1.0.0. It must contain commit 583778c; stop if it does not.

Read CLAUDE.md, docs/requirements/implementation-requirements.md, docs/requirements/business-rules-v1.md (Feature defaults, Reports,
Storage), docs/contract-coverage.md (role table), docs/adr/README.md (ADR-013, 015), docs/domain-events.md (timed jobs, audit),
docs/local-object-storage.md (settings, signed links, limits),
proto/circleup/media/v1/media.proto and docs/status/wave-2-prompts.md.

Tasks, in order, one commit each, message starting with the ID:
CU-075 Media: model albums, items, upload reservations and group quota; migrate
CU-076 Media: implement atomic file-size and storage reservations with concurrency protection
CU-077 Media: configure private S3, scoped IAM, expiry/CORS and local emulator
CU-078 Media: issue authorized signed upload and download requests
CU-079 Media: implement upload finalize and verify actual bytes and MIME
CU-080 Media: publish album items and reconcile reserved/committed quota
CU-081 Media: process thumbnail generation with retry/idempotency
CU-082 Media: clean up expired reservations and incomplete objects
CU-083 Media: test invalid MIME, signature expiry, membership denial and quota race
CU-084 Media: test thumbnails, download and quota reconciliation

Your folders: services/media-svc, docs/status/feat-media.md. For CU-077 also a new folder infra/s3.

Acceptance criteria:
- CU-075, CU-076: 10,000,000 bytes per file and 1,000,000,000 bytes of originals per group, or a tighter limit from Group. Thumbnails do not
  count. Simultaneous reservations never exceed the limit. Migration upgrades, downgrades and matches the models.
- CU-077: a private bucket without public access, minimal rights, and an emulator for local use. No paid AWS resource without my
  approval, no credentials in the repository. The emulator, Media's account and the settings (CIRCLEUP_S3_*) are in Compose. The rest of
  CU-077 is the client in media-svc and, in infra/s3, the policy, CORS and lifecycle for the real bucket, not applied.
- CU-078: an upload link lives at most CIRCLEUP_UPLOAD_URL_SECONDS (900), and Media refuses a longer setting. A download link expires at most 60 seconds after the access check, not after signing. No link to a reported photo after its report closes.
- CU-079: size and type are read from the stored bytes: JPEG, PNG and WebP only. Limits and quota are checked again before publication.
- CU-080: only a validated photo appears in the album. Repeating CompleteUpload changes nothing. Own photos may be deleted by their uploader,
  any photo by the owner. An owner's deletion of another member's photo is audited in the same transaction, a member's own is not.
- CU-081, CU-082: timed jobs from circleup_events (Jobs, JobRunner), not Celery. A restart neither loses nor repeats
  one. A failed thumbnail does not hide the photo. Expired reservations give their quota back and their objects are deleted.
- CU-083, CU-084: tests for each case in the task names, on real PostgreSQL and the emulator, also with decompression bombs and wrong extensions.

Dependencies: Group's Authorize exists. AuthorizeReportedPhoto comes with CU-064 (Track A): use a fake until it is merged.
CU-082 removes expired reservations and incomplete objects: that is a task, not the cleanup of idempotency keys, events or jobs, which
stays off. Sign links with the public endpoint and store with the private one (docs/local-object-storage.md, "What Media must do";
scripts/infra/object-storage/check.py has a tested example). The storage_env fixture gives tests the same settings as Compose.
infra/s3 must also hold the production rule for link age (s3:signatureAge), because the local proxy does not exist there.
The job table needs a migration in media-svc (docs/domain-events.md has it). Media's only allowed caller is api-gateway.

Rules: Work only on these tasks and folders. Protobufs, gateway OpenAPI, Compose, packages/, scripts/ and CI are frozen: stop and
ask me. Do not edit the Excel tracker. No secrets, certificates or real photos in commits. A task is DONE only when its criteria are
met and its tests ran and passed; otherwise OPEN or BLOCKED with the reason. Run targeted tests once per change
(node scripts/test/run.mjs --with storage services/media-svc) and the full suite, lint, types, contracts, secrets and deps once before the PR.
Use your own Compose project, never "circleup", and never build images named circleup/<service>:dev on this computer: the running
development stack uses those names. CI builds them. Only one chat runs a heavy suite at a time: ask the others first.
Do not weaken tests, limits or security checks. Push and open a PR to release/v1.0.0 after each small group of tasks.
Never merge, force-push or delete branches. Say your plan in a few sentences, then start.
```
