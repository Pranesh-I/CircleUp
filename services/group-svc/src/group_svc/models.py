"""SQLAlchemy models owned by group-svc. Migrations are generated from this metadata."""
from __future__ import annotations

from circleup_db import service_base
from circleup_events import Messaging

Base = service_base("group_svc")
#: Outbox and inbox. Call ``messaging.publish(session, payload)`` inside a transaction.
messaging = Messaging(Base.metadata)
