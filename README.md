# CircleUp

A cloud-native group collaboration platform
built using microservices architecture.

## Technology Stack

- Web: Next.js, TypeScript
- Mobile: React Native, Expo
- Backend: Python, FastAPI, gRPC
- Database: PostgreSQL
- Messaging: Redis, RabbitMQ
- Infrastructure: Docker, AWS, Terraform
- CI/CD: GitHub Actions

## Project Status

Under active development.

## Planning baseline

- [Run the MVP locally, demo and runbook (CU-049)](docs/runbooks/mvp-local.md)
- [Requirements, MVP scope, age/rule assumptions and open decisions](docs/requirements/baseline-v2.md)
- [Approved V1 business rules](docs/requirements/business-rules-v1.md)
- [V1 MVP and delivery scope](docs/requirements/mvp-v1.md)
- [Architecture decisions and service boundaries](docs/adr/README.md)
- [Local Compose network, container names and port registry](docs/compose-network-and-ports.md)
- [Local infrastructure bootstrap and validation (CU-008)](docs/infrastructure-bootstrap.md)
- [AWS development configuration, MFA sessions and CU-009 evidence](docs/aws-development.md)
- [LiveKit development access and mobile build prerequisites (CU-010)](docs/livekit-development.md)
- [Offline local CA, workload certificates and tested mTLS (CU-011)](docs/local-mtls.md)
- [CU-010/CU-011 verification results and access blockers](docs/cu-010-011-validation.md)
- [Shared Python gRPC platform: mTLS server skeleton, health checks, errors (CU-012)](packages/circleup-grpc/README.md)
- [CU-012 verification results](docs/cu-012-validation.md)
- [Domain service Dockerfiles, entrypoints and Compose profile (CU-013)](docs/domain-service-images.md)
- [CU-013 verification results](docs/cu-013-validation.md)
- [Service databases and least-privilege roles (CU-014)](docs/service-databases.md)
- [CU-014 verification results](docs/cu-014-validation.md)
- [Database migrations and test databases (CU-015)](docs/database-migrations.md)
- [API contracts: protobuf, REST and compatibility (CU-016, CU-017)](docs/api-contracts.md)
- [API gateway (CU-018)](docs/gateway.md)
- [Pull request checks (CU-147)](docs/pull-request-checks.md)

These records trace to `CircleUp_Architecture_V2_Detailed.pdf` and Pranesh's
approvals of OPEN-01 through OPEN-12 (21 December 2026) and OPEN-17 through
OPEN-20 (22 December 2026) for application V1.
Pranesh is the solo developer; India is the proposed controlled-pilot country.
Development deadline: 27 December 2026; review: 28 December 2026 (IST).
Local Docker Compose comes first; budget is not finalized and paid provisioning
requires explicit approval. OPEN-13 through OPEN-16 remain unresolved, and OPEN-21 is a security gate before public launch;
implementation and acceptance tests are not complete.
