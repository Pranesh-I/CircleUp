# Domain events (CU-016)

Durable messages between services. The contract is
[events.proto](../proto/circleup/common/v1/events.proto): one `DomainEvent` envelope
with one payload. Each payload names its routing key, producers and consumers, and a
test checks them.

**This is a contract. No publisher or consumer exists yet.** Each track builds its own.

| Event | Routing key | From | To |
| --- | --- | --- | --- |
| `AccountDeleted` | `identity.account_deleted` | Identity | The seven other services |
| `AccountDataErased` | `account.data_erased` | The seven other services | Identity |
| `AuditRecorded` | `audit.recorded` | Identity, Media | Group |
| `RulesChanged` | `group.rules_changed` | Group | Location, Call |

Exchange: `circleup.domain.v1`, durable, topic. Body: a binary `DomainEvent`, content
type `application/x-protobuf`. Each consumer has its own durable queue,
`<service>.<routing key>`.

## Delivery rules

Delivery is at least once and in no particular order.

**Publishing**

1. Write the event to the `outbox` table in the same transaction as the change. If the
   event cannot be written, the change must not happen.
2. A relay publishes it as a persistent message and marks it sent only after the broker
   confirms it. The relay keeps trying until then.
3. `event_id` never changes on a retry or republication.

**Consuming**

1. In one transaction, insert `event_id` into the `inbox` table and apply the change.
   If the ID is already there, do nothing.
2. Acknowledge only after the commit.
3. On failure, retry with increasing delays. After the last try the message goes to the
   dead-letter queue, never to nowhere. Alert on any message there.
4. Check that the authenticated broker user equals `producer` and is allowed to send
   that payload. Reject the message otherwise.
5. Ignore a payload that this version does not know, and unknown fields.

Events tell a consumer to act; they do not grant access. Permission always comes from
Group at the time of the action.

## Account deletion

1. Identity disables the account and writes `AccountDeleted` in one transaction. The
   gateway refuses the account from its next request.
2. Identity calls `RevokeSharing` and `RevokeParticipants` from the outbox, so active
   sharing and calls end within 5 seconds.
3. Each consumer erases what it owns, then writes `AccountDataErased` to its outbox in
   the same transaction. If objects outside the database must go, such as photo files,
   it reports only after they are gone.
4. Identity records each report once per service. It republishes the same event
   until all have reported, and raises an alert well before `erase_due_time`. Proposed:
   republish daily, alert when 7 days remain.
5. Deletion is complete only when all seven have reported and Identity has erased its
   own data and the sign-in account.

A consumer that receives the event again after it finished publishes the same report
again. This also covers a restored backup: replay the deletion events before the
restored data is served. How the list of deletions survives a restore is still open
(OPEN-16).

| Service | What it does | Report |
| --- | --- | --- |
| Group | Ends memberships, withdraws pending invitations | `ERASED` |
| Expense | Replaces the account in ledger records with a pseudonymous reference. Keeps nothing else | `PSEUDONYMIZED`, or `ERASED` if there were none |
| Location | Deletes sessions, positions, pins and queued samples | `ERASED` |
| Media | Deletes the account's photos, if you accept decision D4 in the [coverage report](contract-coverage.md) | `ERASED` |
| Call | Removes the account from call records | `ERASED` |
| Event | Removes answers and reminders, and the creator reference | `ERASED` |
| Notification | Deletes devices, preferences and notifications | `ERASED` |

`PSEUDONYMIZED` is approved for Expense only. Which financial fields are kept, and for
how long, is OPEN-18. No retention period may be invented.

## Audit

Identity writes `AuditRecorded` in the transaction that suspends or reinstates the
account. Media does the same for a reported photo:

- **View:** commit the event, then return the link. No event, no link.
- **Delete:** delete the photo and write the event in one transaction. A repeated
  request deletes and records nothing further.

Group stores one `AuditEntry` per event, with `entry_id` equal to `event_id`. An
administrator reads only entries for their own organization. If Group is down, the
event waits in the outbox and the audit entry appears later.

The `reason` is free text. The admin portal must warn against entering personal data.

## Before the first event is used

- **Broker users.** RabbitMQ has one bootstrap user with wide permissions. Each service
  needs its own user, limited to its routing keys, for the `producer` check to mean
  anything.
- **Shared outbox and inbox code.** None exists. Eight tracks would otherwise each
  write their own.

Both change shared files, so they need approval (decision D9 in the coverage report).
