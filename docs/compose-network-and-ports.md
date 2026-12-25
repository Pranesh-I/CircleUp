
# Local Compose networks, names and port registry

Status: local development contract aligned with CircleUp Architecture V2.0.
The eight domain ports and database names come from the approved
[ADR register](adr/README.md#boundary-and-port-contract).

CU-008 implements local PostgreSQL, Redis and RabbitMQ. Their pinned images,
secrets, startup and reproducible checks are documented in the
[infrastructure bootstrap guide](infrastructure-bootstrap.md). Application,
media and observability runtimes remain follow-up work. This registry defines
the network/port contract; it does not by itself establish runtime health.

## Network and naming

The foundation is [infra/compose/compose.yaml](../infra/compose/compose.yaml).
Its project name is `circleup`.

Five project-scoped bridge networks separate application responsibilities
and infrastructure trust boundaries.

| Network key | Default Docker network | Internal | Purpose |
| --- | --- | --- | --- |
| `edge_net` | `circleup_edge_net` | No | Public ingress, web applications and API gateway |
| `svc_net` | `circleup_svc_net` | No | Private gRPC services, gateway and authorized workers |
| `data_net` | `circleup_data_net` | Yes | Databases, caches, brokers and authorized data-access workloads |
| `media_net` | `circleup_media_net` | No | LiveKit, TURN and approved media ingress |
| `storage_net` | `circleup_storage_net` | Yes | Object storage, Media and the browser's storage proxy. Apart from `data_net`, so that the proxy cannot reach a database |

PostgreSQL, Redis and RabbitMQ attach exclusively to `data_net`. Other networks
remain declared for future workloads and are created only when used.

Use Compose-generated container names: `<project>-<service>-<replica>`,
such as `circleup-identity-svc-1`.

Do not set `container_name`: generated names support scaling and separate
checkouts. Use `-p circleup-other` for another project; container and
network names then change together.

Published host ports still need distinct allocations when two stacks
run simultaneously.

Use service DNS names for container connections, such as `postgres:5432`
or `identity-svc:50051`. Inside a container, `localhost` refers to that
container, not another service.

The non-internal networks permit outbound connectivity where required.
This does not automatically publish inbound ports.

The internal data network restricts external connectivity through that
network. Multi-network containers may still have external connectivity
through another attached network.

Compose networks are coarse isolation boundaries, not per-service
firewalls. Preserve gRPC mTLS, actor/job authorization and per-service
database roles.

Production deployments require additional network policies, private DNS,
firewall rules and service identities.

## Network membership

The following table defines planned network membership. Attach workloads
only to networks required by their actual dependencies.

| Compose service / workload | Planned networks |
| --- | --- |
| `caddy-edge` | `edge_net`, `media_net` when acting as approved media ingress |
| `member-web` | `edge_net` |
| `admin-web` | `edge_net` |
| `api-gateway` | `edge_net`, `svc_net` |
| `identity-svc` | `svc_net`, `data_net` |
| `group-svc` | `svc_net`, `data_net` |
| `expense-svc` | `svc_net`, `data_net` |
| `location-svc` | `svc_net`, `data_net` |
| `media-svc` | `svc_net`, `data_net`, `storage_net` |
| `object-storage` | `storage_net` |
| `object-storage-edge` | `storage_net`, `media_net` |
| `call-svc` | `svc_net`, `data_net`; `media_net` with `livekit.yaml`, to reach LiveKit's room API |
| `event-svc` | `svc_net`, `data_net` |
| `notification-svc` | `svc_net`, `data_net` |
| `postgres` | `data_net` |
| `redis` | `data_net` |
| `rabbitmq` | `data_net` |
| `livekit-net` | `media_net`, `edge_net`. Holds the network that `livekit` and `livekit-edge` share |
| `livekit` | That of `livekit-net`. TURN is part of LiveKit |
| `livekit-edge` | That of `livekit-net`; `edge_net` only for LiveKit's webhooks to the gateway |
| `location-worker` | `data_net`; `svc_net` if RPC access is required |
| Outbox publishers and consumers | `data_net` and/or `svc_net`, according to dependencies |
| `prometheus` | Authorized metrics networks only |
| `grafana` | Private network providing access to Prometheus |
| `otel-collector` | Authorized telemetry networks only |

Each domain service may access only its owned logical database through
its restricted database role; CU-014 enforces this with per-database
`CONNECT` grants (see [service databases](service-databases.md)).

Do not attach unrelated services to `data_net` or `media_net` merely
for convenience.

Exact worker, media and observability network attachments must be
reviewed when their runtime configurations are implemented.

The `livekit` rows describe the self-hosted LiveKit of the opt-in
`infra/compose/livekit.yaml` ([LiveKit for calls](../infra/livekit/README.md)).
The existing managed `circleup-dev` Cloud project is an optional external
development target, not a Compose container or an additional domain service.
See [CU-010 LiveKit development access](livekit-development.md) for the mode
distinction, credential handling and outstanding mobile/media validation.

## Domain service registry

All ports below are private TCP gRPC listeners on `svc_net`, with no
host publication.

CU-018 implements `api-gateway` in the same `services` profile; see the
[gateway guide](gateway.md).

CU-013 implements these eight services in Compose behind the opt-in
`services` profile; see [domain service images](domain-service-images.md).

Each service keeps its existing repository folder and owns its logical
database and restricted role on the initial shared PostgreSQL server.

Exactly eight domain services exist. Gateway, workers and infrastructure
add deployment units without introducing additional domain services.

| Compose service / DNS | Default container name | Container port | Owned database |
| --- | --- | --- | --- |
| `identity-svc` | `circleup-identity-svc-1` | 50051 | `identity_db` |
| `group-svc` | `circleup-group-svc-1` | 50052 | `group_db` |
| `expense-svc` | `circleup-expense-svc-1` | 50054 | `expense_db` |
| `location-svc` | `circleup-location-svc-1` | 50055 | `location_db` |
| `media-svc` | `circleup-media-svc-1` | 50056 | `media_db` |
| `call-svc` | `circleup-call-svc-1` | 50057 | `call_db` |
| `event-svc` | `circleup-event-svc-1` | 50058 | `event_db` |
| `notification-svc` | `circleup-notification-svc-1` | 50059 | `notification_db` |

**50053 is reserved and unassigned.** Do not allocate it to a policy
service, worker, health endpoint or other workload.

Group owns rules under ADR-006.

## Supporting deployment units and port allocations

These are listener and publication allocations. Local infrastructure implements
the PostgreSQL, Redis and RabbitMQ rows; other workloads remain planned.

Each unit uses `circleup-<service>-1` as its default container name.

Host bindings below apply only to local development once the unit
is implemented.

The LiveKit rows apply only with the opt-in `livekit.yaml` (CU-100). Connecting to
LiveKit Cloud does not require publishing those ports on the development host;
Cloud connectivity follows the provider's endpoints and firewall requirements.
`compose.yaml` itself contains no LiveKit and publishes no port for it.

| Compose service / DNS | Container listener | Planned local host binding | Purpose |
| --- | --- | --- | --- |
| `caddy-edge` | 80/TCP, 443/TCP | `127.0.0.1:8080:80`, `127.0.0.1:8443:443` | HTTP redirect and HTTPS/WSS ingress |
| `api-gateway` | 8080/TCP | None | Private TLS REST/WebSocket ingress behind edge |
| `member-web` | 3000/TCP | None | Member application behind edge |
| `admin-web` | 3001/TCP | None | Admin application behind edge |
| `postgres` | 5432/TCP | None | Eight isolated logical databases and roles |
| `redis` | 6379/TCP | None | Streams, caches and live fanout |
| `rabbitmq` | 5671/TCP | None | Private AMQPS durable job broker |
| `rabbitmq` | 15672/TCP | None | Optional management UI, disabled or private |
| `object-storage` | 9000/TCP | None | Private S3-compatible storage over TLS, local and CI only |
| `object-storage-edge` | 8080/TCP | `127.0.0.1:9480:8080`, port from `CIRCLEUP_STORAGE_PORT` | Signed object requests from a browser on this computer. Opt-in, in `storage-browser.yaml` |
| `phone-gateway-edge` | 8080/TCP | `127.0.0.1:9490:8080`, port from `CIRCLEUP_PHONE_GATEWAY_PORT` | The public API for a phone on a USB cable, development only. Plain HTTP on this computer and the cable, verified TLS to the gateway. Opt-in, in `phone-gateway.yaml` |
| `livekit` | 7880/TCP | None | Signalling, on loopback of the shared network only |
| `livekit-edge` | 7443/TCP | `127.0.0.1:7443:7443/tcp` | HTTPS/WSS signalling for apps |
| `livekit-edge` | 7442/TCP | `127.0.0.1:7442:7442/tcp` | The same signalling without TLS, for development only. Opt-in, in `livekit-local.yaml` |
| `livekit-edge` | 7444/TCP | None | LiveKit's room API over TLS, for Call |
| `livekit-edge` | 7890/TCP, 7891/TCP | None | Webhooks to the gateway and the health check, on loopback of the shared network only |
| `livekit` | 7881/TCP | `127.0.0.1:7881:7881/tcp` | Direct RTC TCP fallback |
| `livekit` | 50000-60000/UDP | `127.0.0.1:50000-50099:50000-50099/udp` locally | Direct WebRTC UDP media |
| `livekit` | 5349/TCP | `127.0.0.1:5349:5349/tcp` | TURN over TLS |
| `livekit` | 3478/UDP | `127.0.0.1:3478:3478/udp` | UDP TURN |
| `prometheus` | 9090/TCP | None | Private metrics collection |
| `grafana` | 3000/TCP | None | Private monitoring dashboards |
| `otel-collector` | 4317/TCP | None | OTLP gRPC telemetry ingestion |
| `location-worker` | None | None | Redis Streams to PostgreSQL/outbox processing. Starts with the other services since CU-070 |

TURN is part of LiveKit. Its relay ports, 30000-30999/UDP, are used inside the shared
network only and are not published.

Additional domain outbox publishers and RabbitMQ consumers are named
when their runtime boundaries are implemented. Reserve no inbound
ports for them by default.

The mobile application runs in the host/device toolchain rather than
a backend container.

Object storage in Compose is for local development and CI; production uses Amazon S3
([local object storage](local-object-storage.md)).

## TLS and media requirements

RabbitMQ must use the registered AMQPS listener on port 5671.
Configure TLS certificates and broker authentication when implementing
the runtime.

PostgreSQL and Redis accept only TLS on their registered ports, also in local
Compose ([private data security](private-data-security.md)). The one exception is
the disposable test database of `scripts/test/run.mjs`. Object storage also speaks only
TLS; its proxy accepts plain HTTP, on 127.0.0.1 only.

Self-hosted LiveKit must use the registered UDP media range of 50000-60000.

Local development publishes the first 100 of them, because Docker Desktop starts a proxy for
each published port.
Do not enable single-port UDP mux on port 7882 under this contract.

These local listener settings do not configure or prove the managed provider's
media region, TURN routing or connectivity. Do not open the local UDP/TURN port
range merely to use the existing Cloud project.

LiveKit advertised addresses, TLS, firewall rules and connectivity
require runtime verification.

The proposed local UDP publication range must be checked for host
port conflicts and Docker Desktop resource overhead before startup.

TURN credentials and any required relay port range must be configured
and reviewed when TURN is implemented.

Loopback bindings support same-host development only. Physical mobile
devices need a separately reviewed LAN binding, firewall and
certificate configuration.

Do not change bindings to `0.0.0.0` as an implicit workaround.

Production ingress uses approved public HTTPS and deliberate media
ports. Business services, databases, brokers and observability
listeners must not be publicly mapped.

Observability administration requires approved private access,
such as VPN or SSO.

## Adding a runtime service

1. Implement the service image and configuration using its registered
   name and listener. Pin an appropriate image version or digest
   after compatibility checks.
2. Attach the service only to its required networks using the
   network membership contract.
3. Keep domain gRPC, database, Redis and broker listeners unpublished.
   Use container DNS for application connections.
4. Publish only registered client ingress and media ports, with
   explicit bindings and protocols. `expose` is documentation,
   not a firewall or host mapping.
5. Supply secrets through ignored local configuration or secret
   mounts. Preserve mTLS and service authorization requirements
   from ADR-002.
6. Update this registry alongside any listener, network membership
   or host-port change.
7. Check protocol, IP and port collisions before starting containers.

## Validation

From the repository root, inspect the Compose model without starting
containers or pulling images:

```bash
docker compose -f infra/compose/compose.yaml config

docker compose --all-resources -f infra/compose/compose.yaml config

docker compose -f infra/compose/compose.yaml config --quiet
```

Compose may omit unused networks from its default rendered model
because no service references them yet.

The `--all-resources` option includes unused resources when supported
by the installed Compose version.

CU-008 infrastructure startup, authentication, persistence and network checks
are covered by the bootstrap guide. Domain gRPC/mTLS and LiveKit media checks
remain dependent on their future runtime implementations.

T-10 remains NOT RUN. Defining this registry does not prove runtime
topology or isolation.

## References

- CircleUp Architecture V2.0, Docker network and complete port registry.
- [ADR register](adr/README.md)
- [Compose networks](https://docs.docker.com/reference/compose-file/networks/)
- [Compose services](https://docs.docker.com/reference/compose-file/services/)
- [LiveKit ports and firewall](https://docs.livekit.io/transport/self-hosting/ports-firewall/)

## CU-011 certificate and transport verification

[Local mTLS](local-mtls.md) now supplies unique workload certificates and required
RabbitMQ client-certificate authentication on the existing private 5671 listener.
The separate [mTLS probe stack](../infra/compose/mtls-test.yaml) creates only an
isolated internal test network with the eight service ports and no host bindings.
Its Python TLS probes do not implement application gRPC services or alter this
registry's deployment memberships. No CA signing key is mounted in either stack.
