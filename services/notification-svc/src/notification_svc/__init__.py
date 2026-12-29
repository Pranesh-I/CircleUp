"""CircleUp notification-svc: notification preferences and delivery.

Owns database `notification_db` (ADR-003) and listens for private mTLS gRPC on port 50059.
"""

SERVICE_NAME = "notification-svc"
