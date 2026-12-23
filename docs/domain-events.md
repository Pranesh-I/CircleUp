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

**Dead letters** (CU-052)

A consumer logs an error with the queue's name for each message it gives up on. The check
below also sees messages that the broker itself gave up on. It exits with 1 if a dead-letter
queue has messages, so a scheduler can run it. Nothing runs it automatically yet; central
monitoring is CU-153.

```sh
node scripts/infra/dead-letters.mjs                                   # check and list
node scripts/infra/dead-letters.mjs --resend group-svc.audit.recorded # after fixing the cause
```

Sending a message again keeps its event ID and sender, so the inbox still ignores a duplicate.
Services have no rights on dead-letter queues. The script creates a broker user for one run and
deletes it. If the script is killed, remove the user with `rabbitmqctl list_users` and
`rabbitmqctl delete_user circleup_resend_<id>`.

**Old sent events** (CU-052)

`event_workers(..., keep_sent_events=timedelta(...))` deletes events that were sent longer ago
than that, every hour in small batches. Without the argument they are kept, and no service sets
it yet because **the period is not decided**. A deleted event cannot be republished, so Identity
needs more than the 30 days of an account deletion. Unsent events and the inbox are never deleted.

## Timed jobs

Timed jobs, such as reminders and expiry, do not go through RabbitMQ. They are rows in the
owning service's database (ADR-013, CU-052). No service uses them yet; Event is the first (CU-098).

```python
jobs = Jobs(Base.metadata)                                      # models.py

async with sessions.begin() as session:                         # the change and its job commit together
    ...
    await jobs.schedule(session, "remind", f"{event_id}:{start}", remind_at, {"event_id": event_id})

runner = JobRunner(jobs, sessions, {"remind": remind})          # async def remind(session, job)
async with event_workers(settings, messaging, sessions, handlers, jobs=runner):
    ...
```

- Name and key identify a job. Scheduling it again moves the waiting job. A job that ran does not
  run again, so use a new key for a new occurrence, for example with the event's start time.
- A lock gives each due job to one runner, also with several replicas.
- The handler's database changes commit together with the mark that the job is finished: they
  happen exactly once. A call to another service can be repeated, so send `job.job_id` as its
  idempotency key, or publish an event instead.
- A failed job is undone and retried after 5, 10, 20 seconds and so on, up to an hour. It is never
  given up. From the sixth failure each one is logged as an error. A handler has 20 seconds.
- A job that is interrupted by a crash or restart runs again. One that became due while the service
  was down runs late: the handler decides from `job.due_time` whether it still makes sense.
- Put IDs in the payload, not personal data. `prune(session, before)` deletes finished jobs.

The service adds the table in its own next migration:

```python
from sqlalchemy.dialects import postgresql

def upgrade() -> None:
    op.create_table(
        "job",
        sa.Column("job_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("key", sa.Text(), nullable=False),
        sa.Column("payload", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("due_time", sa.DateTime(timezone=True), nullable=False),
        sa.Column("next_attempt_time", sa.DateTime(timezone=True), nullable=False),
        sa.Column("attempts", sa.Integer(), server_default="0", nullable=False),
        sa.Column("create_time", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("finish_time", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("job_id", name=op.f("pk_job")),
        sa.UniqueConstraint("name", "key", name=op.f("uq_job_name_key")),
        schema=SCHEMA,
    )
    op.create_index(op.f("ix_job_next_attempt_time"), "job", ["next_attempt_time"], schema=SCHEMA,
                    postgresql_where=sa.text("finish_time IS NULL"))


def downgrade() -> None:
    op.drop_table("job", schema=SCHEMA)
```

## Permission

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
