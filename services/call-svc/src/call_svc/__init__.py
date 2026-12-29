"""CircleUp call-svc: call rooms, seat limits and LiveKit admission.

Owns database `call_db` (ADR-003) and listens for private mTLS gRPC on port 50057.
"""

SERVICE_NAME = "call-svc"
