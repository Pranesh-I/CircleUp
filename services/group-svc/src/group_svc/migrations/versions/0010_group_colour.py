"""Lets the owner of a group choose its colour (CU-121).

Only adds a column that may be empty, so the version of the service from before still works with it.

Revision: 0010
Revises: 0009
"""
import sqlalchemy as sa
from alembic import op

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None

SCHEMA = "group_svc"


def upgrade() -> None:
    op.add_column("groups", sa.Column("colour", sa.SmallInteger(), nullable=True), schema=SCHEMA)
    op.create_check_constraint(op.f("ck_groups_colour_known"), "groups", "colour BETWEEN 1 AND 9", schema=SCHEMA)


def downgrade() -> None:
    op.drop_column("groups", "colour", schema=SCHEMA)
