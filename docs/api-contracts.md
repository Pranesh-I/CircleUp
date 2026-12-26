# API contracts (CU-016, CU-017)

`proto/` is the only place where APIs are defined. Everything else is generated:

| File | Generated from |
| --- | --- |
| `packages/circleup-proto/src` | Python messages and gRPC stubs |
| [gateway/openapi/openapi.v1.json](../gateway/openapi/openapi.v1.json) | Public REST API, for web and mobile clients |

```sh
node scripts/contracts/generate.mjs                    # after editing a .proto file
node scripts/contracts/check-compat.mjs                # compare with origin/release/v1.0.0
```

These files are shared and frozen since 23 December 2026, see the
[coverage report](contract-coverage.md). Ask Pranesh before changing them.
Messages sent between services through RabbitMQ are in [domain events](domain-events.md).

## Public and internal methods

A method with the `(circleup.common.v1.http)` option has exactly one REST route. A
method without it is internal: clients cannot call it, and only the services named in
its `callers` option can. Fields
named in the path come from the path. `GET` and `DELETE` take the other fields from
the query, other methods from a JSON body.

Methods marked `idempotency_level = NO_SIDE_EFFECTS` are the only ones the client
library retries. Every `GET` is marked.

## Conventions

- JSON uses camelCase names and enum value names. 64-bit integers are strings, so
  that JavaScript does not round them. Amounts are integer minor units.
- An unknown request field is rejected. Clients must ignore unknown response fields
  and enum values.
- Requests never name the caller. The gateway passes the authenticated account to
  the service, and an `account_id` in a request always names somebody else.
- `optional` fields in `PATCH` requests are left unchanged when omitted.
- A stale `expected_version` or `expected_revision` fails with `STALE_VERSION`.
- Only registration may receive a date of birth. Other services ask Identity
  `CheckEligibility`.

## Errors

Raise a `circleup_grpc` error in the service. The gateway returns:

```json
{"error": {"code": "RESOURCE_EXHAUSTED", "reason": "GROUP_FULL", "message": "...", "requestId": "..."}}
```

Clients should branch on `reason`. Shared reasons are listed in
[errors.proto](../proto/circleup/common/v1/errors.proto).

| gRPC status | HTTP |
| --- | --- |
| `INVALID_ARGUMENT`, `OUT_OF_RANGE` | 400 |
| `UNAUTHENTICATED` | 401 |
| `PERMISSION_DENIED` | 403 |
| `NOT_FOUND` | 404 |
| `ALREADY_EXISTS`, `ABORTED` | 409 |
| `FAILED_PRECONDITION` | 422 |
| `RESOURCE_EXHAUSTED` | 429 |
| `UNIMPLEMENTED` | 501 |
| `UNAVAILABLE` | 503 |
| `DEADLINE_EXCEEDED` | 504 |
| Anything else | 500, with no detail |

## Request IDs

Send `X-Request-ID` (1 to 128 letters, digits, `.`, `_` or `-`) or let the gateway
create one. It is returned on every response and appears in the logs of every service
the request reached.

## Idempotency keys

Send `Idempotency-Key` in the same format on every write, and the same key when retrying it.
`CreateExpense`, `ProposeSettlement` and `SendChatMessage` refuse a request without one
(`IDEMPOTENCY_KEY_REQUIRED`). The option `idempotency_key_required` in the route marks such
methods, and the gateway and the service library both enforce it.

The shared code for this is `IdempotencyKeys` in
[circleup-db](../packages/circleup-db/src/circleup_db/idempotency.py) (CU-051):

- One key counts per account, operation and group.
- The key, a hash of the request and the response are stored in the same transaction as the change.
- Same key, same request: the stored response is returned and nothing changes.
- Same key, different request: 409 `IDEMPOTENCY_KEY_REUSED`.
- Two calls at once: the second waits. It gets the first one's response, or runs if the first one failed.
- A failed attempt stores nothing, so the same key may be used again.

No service uses it yet. Expense is the first (CU-085, CU-089).

### Use it in a service

```python
idempotency = IdempotencyKeys(Base.metadata)          # models.py

async def CreateExpense(self, request, context):
    async with sessions.begin() as session:
        await authorize(...)                          # first, so that a repeat is checked again
        return await idempotency.run(session, request, CreateExpenseResponse,
                                     lambda: create(session, request), group_id=request.group_id)
```

- `create` writes only through `session` and publishes events through the outbox. An effect
  outside the database is not undone and not protected.
- Do not use it for a response with a secret, such as an invitation code: the response is stored.
- When an account is erased, call `forget(session, account_id)`.
- `prune(session, before)` deletes old keys. A repeat that arrives later runs again. **How long
  to keep keys is not decided**, so nothing calls it yet.

The service adds the table in its own next migration:

```python
def upgrade() -> None:
    op.create_table(
        "idempotency_key",
        sa.Column("account_id", sa.Text(), nullable=False),
        sa.Column("operation", sa.Text(), nullable=False),
        sa.Column("group_id", sa.Text(), nullable=False),
        sa.Column("key", sa.Text(), nullable=False),
        sa.Column("request_hash", sa.LargeBinary(), nullable=False),
        sa.Column("response", sa.LargeBinary(), nullable=False),
        sa.Column("create_time", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("account_id", "operation", "group_id", "key", name=op.f("pk_idempotency_key")),
        schema=SCHEMA,
    )
    op.create_index(op.f("ix_idempotency_key_create_time"), "idempotency_key", ["create_time"], schema=SCHEMA)


def downgrade() -> None:
    op.drop_table("idempotency_key", schema=SCHEMA)
```

## Compatibility

Allowed: new methods, new messages, new optional fields, new enum values.
Not allowed in `v1`: removing or renaming a method, field, route or enum value, or
changing a type or number. Add a new field or a `v2` package instead. The check runs
on every pull request.
