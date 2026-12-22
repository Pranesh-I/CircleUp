"""Approved service/port registry and workload identity conventions.

The values mirror docs/adr/README.md (ADR-001 boundary and port contract) and
infra/pki/identities.json (CU-011). Changing them is an architecture change.
"""
from __future__ import annotations

from types import MappingProxyType

TRUST_DOMAIN = "circleup.local"

#: Exactly the eight approved domain services and their private gRPC ports.
SERVICE_PORTS = MappingProxyType(
    {
        "identity-svc": 50051,
        "group-svc": 50052,
        "expense-svc": 50054,
        "location-svc": 50055,
        "media-svc": 50056,
        "call-svc": 50057,
        "event-svc": 50058,
        "notification-svc": 50059,
    }
)

#: Ports that must never be bound. 50053 is reserved and unassigned (ADR-001).
RESERVED_PORTS = frozenset({50053})

#: Workloads that may appear as gRPC callers in a service peer allowlist.
#: RabbitMQ and the infrastructure verifier hold certificates but never call
#: domain RPCs, so they are deliberately absent.
CALLER_WORKLOADS = frozenset({"api-gateway", "location-worker", *SERVICE_PORTS})


#: Who may call each service's domain RPCs. Compose must match this exactly.
#: Domain services call Group to authorize actions and read rules. Identity and
#: Group call Location and Call to revoke active sessions within 5 seconds.
SERVICE_PEERS = MappingProxyType(
    {
        "identity-svc": frozenset({"api-gateway", "expense-svc", "group-svc", "notification-svc"}),
        "group-svc": frozenset(
            {
                "api-gateway",
                "call-svc",
                "event-svc",
                "expense-svc",
                "identity-svc",
                "location-svc",
                "location-worker",
                "media-svc",
                "notification-svc",
            }
        ),
        "expense-svc": frozenset({"api-gateway"}),
        "location-svc": frozenset({"api-gateway", "group-svc", "identity-svc"}),
        "media-svc": frozenset({"api-gateway"}),
        "call-svc": frozenset({"api-gateway", "event-svc", "group-svc", "identity-svc"}),
        "event-svc": frozenset({"api-gateway"}),
        "notification-svc": frozenset(
            {
                "api-gateway",
                "call-svc",
                "event-svc",
                "expense-svc",
                "group-svc",
                "identity-svc",
            }
        ),
    }
)


def spiffe_id(workload: str) -> str:
    """Return the URI SAN that CU-011 issues for ``workload``."""
    return f"spiffe://{TRUST_DOMAIN}/{workload}"


def workload_from_spiffe_id(uri: str) -> str | None:
    """Return the workload for a URI in the CircleUp trust domain, else None."""
    prefix = f"spiffe://{TRUST_DOMAIN}/"
    if not uri.startswith(prefix):
        return None
    workload = uri[len(prefix):]
    if not workload or "/" in workload:
        return None
    return workload
