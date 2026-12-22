# Domain events (CU-016)

Durable messages between services. The contract is
[events.proto](../proto/circleup/common/v1/events.proto): one `DomainEvent` envelope
with one payload. Each payload names its routing key, producers and consumers, and a
test checks them.

The shared code is in [circleup-events](../packages/circleup-events). It is tested against
a real broker, but **no service uses it yet**. Each track adds its own handlers.

| Event | Routing key | From | To |
| --- | --- | --- | --- |
| `AccountDeleted` | `identity.account_deleted` | Identity | The seven other services |
| `AccountDataErased` | `account.data_erased` | The seven other services | Identity |
| `AuditRecorded` | `audit.recorded` | Identity, Media, Call | Group |
| `RulesChanged` | `group.rules_changed` | Group | Location, Call |

Exchange: `circleup.domain.v1`, durable, topic. Body: a binary `DomainEvent`, content
type `application/x-protobuf`. Each consumer has its own durable queue,
`<service>.<routing key>`, and a dead-letter queue with `.dead` at the end.

## Use it in a service

```python
from circleup_events import BrokerSettings, Handler, event_workers

async with sessions.begin() as session:      # the change and its event commit together
    ...
    await messaging.publish(session, AccountDeleted(account_id=account_id))

# In the service's lifespan. Handlers run in the transaction that records the event.
async with event_workers(BrokerSettings.from_env(), messaging, sessions,
                         {"account_deleted": Handler(apply=erase, repeat=report_again)}):
    ...
```

`messaging` is in each service's `models.py`. `repeat` is optional and runs when the same
event arrives again. A handler changes only its own database.

## Broker access

`node scripts/infra/provision-broker.mjs` creates one user, its permissions and the
queues per service. It is safe to run again and deletes nothing. Its input,
`infra/rabbitmq/topology.json`, is generated from `events.proto`, and CI checks it.

A service may publish only its own event types, read only its own queues and create
nothing. RabbitMQ refuses a message that names another sender. The bootstrap user is for
administration only.

## Delivery rules

Delivery is at least once and in no particular order.

**Publishing**

1. Write the event to the `outbox` table in the same transaction as the change. If the
   event cannot be written, the change must not happen.
2. A relay publishes it as a persistent message and marks it sent only after the broker
   confirms it. The relay keeps trying until then,
   also while the broker is down.
3. `event_id` never changes on a retry or republication.

**Consuming**

1. In one transaction, insert `event_id` into the `inbox` table and apply the change.
   If the ID is already there, do nothing.
2. Acknowledge only after the commit.
3. On failure, retry with increasing delays. After 6 failures the message goes to the
   dead-letter queue, never to nowhere. Outages of the database, Group or Identity do not
   count as failures.
4. Check that the authenticated broker user equals `producer` and is allowed to send
   that payload. Reject the message otherwise.
5. A payload that this version does not know goes to the dead-letter queue, so that it is
   not lost. Unknown fields are ignored.

Not built yet: an alert on dead-letter queues, a tool to send their messages again, and a
schedule that calls `prune` to delete sent events. They belong to the operations tasks.

Timed jobs, such as reminders and expiry, do not go through RabbitMQ. They are rows in the
owning service's database (ADR-013). The shared code for them is not built yet (CU-052).

Events tell a consumer to act; they do not grant access. Permission always comes from
Group at the time of the action.

## Account deletion

1. Identity disables the account and writes `AccountDeleted` in one transaction. The
   gateway refuses the account from its next request.
2. In the same transaction Identity stores requests to call `RevokeSharing` and
   `RevokeParticipants`, and repeats them until they succeed. The leases described in the
   [five-second budget](requirements/business-rules-v1.md#five-second-revocation-budget) end
   active sharing and calls even if they never arrive.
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
| Group | Passes on owned groups, ends memberships, withdraws pending invitations | `ERASED` |
| Expense | Replaces the account in ledger records with a pseudonymous reference. Keeps nothing else | `PSEUDONYMIZED`, or `ERASED` if there were none |
| Location | Deletes sessions, positions, pins and queued samples | `ERASED` |
| Media | Deletes the account's photos | `ERASED` |
| Call | Removes the account from call records | `ERASED` |
| Event | Removes answers and reminders, and the creator reference | `ERASED` |
| Notification | Deletes devices, preferences and notifications | `ERASED` |

`PSEUDONYMIZED` is approved for Expense only. It keeps amounts, currency, dates and the
reference while the group exists and while a debt is outstanding, and cancels open
settlement proposals. Legal retention
is OPEN-13. No retention period may be invented.

**Owned groups.** Group passes each one to the longest-standing eligible member, as defined
in the [business rules](requirements/business-rules-v1.md#lifecycle-region-moderation-and-storage-open-17-to-open-20).
If no member is eligible, the group closes. If Identity cannot be asked, the event is
retried later and nothing is decided.

## Audit

Identity writes `AuditRecorded` in the transaction that suspends or reinstates an
account, or removes an organization member. A platform administrator's appointment of an organization administrator is recorded in the
same way. Media records an owner who deletes another member's photo, and Call an owner who
ends another member's call. For these two, `group_id` is set and Group adds its organization.

For a reported photo:

- **View:** commit the event, then return the link. No event, no link.
- **Delete:** delete the photo and write the event in one transaction. A repeated
  request deletes and records nothing further.

Group stores one `AuditEntry` per event, with `entry_id` equal to `event_id`. An
administrator reads only entries for their own organization. If Group is down, the
event waits in the outbox and the audit entry appears later.

The `reason` is free text. The admin portal must warn against entering personal data.
