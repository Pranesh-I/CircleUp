"""CircleUp group-svc: groups, membership and the authoritative rules, revisions and reports.

Owns database `group_db` (ADR-003) and listens for private mTLS gRPC on port 50052.
"""

SERVICE_NAME = "group-svc"
