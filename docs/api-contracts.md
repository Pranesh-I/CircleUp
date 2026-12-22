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
`CreateExpense` and `ProposeSettlement` refuse a request without one
(`IDEMPOTENCY_KEY_REQUIRED`). The option `idempotency_key_required` in the route marks such
methods, and the gateway and the service library both enforce it.

What the service must do with the key (CU-051, not built yet):

- One key counts per account, operation and group.
- Store the key, a hash of the request and the result in the same transaction as the change.
- Same key, same request: return the stored result and change nothing.
- Same key, different request: fail with 409 `IDEMPOTENCY_KEY_REUSED`.

## Compatibility

Allowed: new methods, new messages, new optional fields, new enum values.
Not allowed in `v1`: removing or renaming a method, field, route or enum value, or
changing a type or number. Add a new field or a `v2` package instead. The check runs
on every pull request.
