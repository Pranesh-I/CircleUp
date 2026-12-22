"""Alembic environment; the shared runner supplies settings and locking."""
from circleup_db.migrate import run_env
from identity_svc.models import Base

run_env(Base.metadata)
