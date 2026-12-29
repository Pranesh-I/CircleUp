"""Lets administrators page through all groups (CU-064).

Revision: 0009
Revises: 0008
"""
from alembic import op

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None

SCHEMA = "group_svc"


def upgrade() -> None:
    op.create_index(op.f("ix_groups_create_time_group_id"), "groups", ["create_time", "group_id"], schema=SCHEMA)


def downgrade() -> None:
    op.drop_index(op.f("ix_groups_create_time_group_id"), "groups", schema=SCHEMA)
