"""SQLAlchemy models owned by location-svc. Migrations are generated from this metadata."""
from __future__ import annotations

from circleup_db import service_base
from circleup_events import Messaging

Base = service_base("location_svc")
#: Outbox and inbox. Call ``messaging.publish(session, payload)`` inside a transaction.
messaging = Messaging(Base.metadata)
