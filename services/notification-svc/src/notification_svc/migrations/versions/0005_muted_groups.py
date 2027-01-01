"""Groups that somebody does not want to hear (CU-264).

Only adds a column, so the version of the service from before still works with it.

Revision: 0005
Revises: 0004
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None

SCHEMA = "notification_svc"


def upgrade() -> None:
    op.add_column("preferences", sa.Column("muted_group_ids", postgresql.ARRAY(sa.Text()), server_default="{}", nullable=False),
                  schema=SCHEMA)


def downgrade() -> None:
    op.drop_column("preferences", "muted_group_ids", schema=SCHEMA)
