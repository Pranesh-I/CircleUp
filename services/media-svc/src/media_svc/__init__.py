"""CircleUp media-svc: file metadata, storage quotas and signed object access.

Owns database `media_db` (ADR-003) and listens for private mTLS gRPC on port 50056.
"""

SERVICE_NAME = "media-svc"
