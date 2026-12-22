"""Alembic environment; the shared runner supplies settings and locking."""
from call_svc.models import Base
from circleup_db.migrate import run_env

run_env(Base.metadata)
