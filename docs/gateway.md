# API gateway (CU-018)

The gateway in [gateway/](../gateway) is the only way for clients to reach the domain
services. It authenticates the request, turns JSON into one gRPC call to the owning
service, and turns the reply or error back into JSON. It has no database and no
domain logic.

## Add or change a route

Edit the service's `.proto` file and regenerate; the gateway picks the route up from
there. See [API contracts](api-contracts.md). No gateway code changes.

Some routes cannot be generated, such as WebSockets and provider webhooks. They go in
`gateway/src/circleup_gateway/routers/<domain>.py`. Each track owns its own file.
Call `authenticate` first, unless the route verifies its own signature. Use
`app.state.backends.stream(...)` for the `Watch...` methods.

## Authentication

Clients send `Authorization: Bearer <access token>`. The gateway asks Identity
`ResolvePrincipal` on every request, so a suspended account is refused at once.

| Situation | Response |
| --- | --- |
| No token, malformed or rejected token | 401 `UNAUTHENTICATED` |
| Signed in but not registered | 403 `ACCOUNT_NOT_REGISTERED`, except when registering |
| Account not active | 403 `ACCOUNT_NOT_ACTIVE` |
| Identity unavailable | 503 |
| Identity track has not built `ResolvePrincipal` yet | 501 `NOT_IMPLEMENTED` |

The gateway passes the account to services as call metadata. Headers from clients
cannot set it. Services trust this because of mTLS and caller lists, which is accepted for
local development only (OPEN-21). In a service, use `circleup_grpc.current_actor()`.

Tests can pass any object with an `authenticate(token)` method to `create_app`. The
gateway image has no switch that turns authentication off.

## Health

| Path | Meaning |
| --- | --- |
| `/healthz` | The process is running. Used by the container health check |
| `/readyz` | 200 when every required service is serving, otherwise 503. Lists all eight |

Both are for the private network; the edge proxy must not publish them. The required
services default to Identity and Group. Without them no group action can be allowed.

## Configuration

| Variable | Default |
| --- | --- |
| `CIRCLEUP_TLS_DIR` | `/run/secrets`, with `ca.crt`, `tls.crt` and `tls.key` |
| `CIRCLEUP_GATEWAY_REQUIRED_SERVICES` | `identity-svc,group-svc` |
| `CIRCLEUP_GATEWAY_MAX_BODY_BYTES` | `1048576` |
| `CIRCLEUP_LOG_LEVEL` | `INFO` |

It listens on 8080 with TLS inside the private network and publishes no host port.
The edge proxy (`caddy-edge` in the [port registry](compose-network-and-ports.md)) is
not built yet, so a browser on the host cannot reach the gateway.

## Verify

```sh
node scripts/test/run.mjs gateway         # tests over real mTLS
node scripts/platform/verify-stack.mjs    # builds and runs the whole stack
```
