"""CircleUp event-svc: group events and scheduling.

Owns database `event_db` (ADR-003) and listens for private mTLS gRPC on port 50058.
"""

SERVICE_NAME = "event-svc"
