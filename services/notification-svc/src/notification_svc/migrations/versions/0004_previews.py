"""What a push message may show, and who does not want that (CU-254).

Only adds columns, so the version of the service from before still works with it.

Revision: 0004
Revises: 0003
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None

SCHEMA = "notification_svc"


def upgrade() -> None:
    op.add_column("notification", sa.Column("preview", postgresql.JSONB(astext_type=sa.Text()), nullable=True), schema=SCHEMA)
    op.add_column("preferences", sa.Column("hide_previews", sa.Boolean(), server_default="false", nullable=False), schema=SCHEMA)


def downgrade() -> None:
    op.drop_column("preferences", "hide_previews", schema=SCHEMA)
    op.drop_column("notification", "preview", schema=SCHEMA)
