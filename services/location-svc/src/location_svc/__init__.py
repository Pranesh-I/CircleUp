"""CircleUp location-svc: consent-based live location sessions and retention.

Owns database `location_db` (ADR-003) and listens for private mTLS gRPC on port 50055.
"""

SERVICE_NAME = "location-svc"
