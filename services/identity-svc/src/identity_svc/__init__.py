"""CircleUp identity-svc: accounts, verified contacts, organizations and principals.

Owns database `identity_db` (ADR-003) and listens for private mTLS gRPC on port 50051.
"""

SERVICE_NAME = "identity-svc"
