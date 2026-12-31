"""Who is on the way to an event, and who has arrived (CU-260).

Only adds a table, so the version of the service from before still works with it.

Revision: 0005
Revises: 0004
"""
import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None

SCHEMA = "event_svc"
TIMESTAMP = sa.DateTime(timezone=True)


def upgrade() -> None:
    op.create_table(
        "journey",
        sa.Column("event_id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Text(), nullable=False),
        sa.Column("leave_time", TIMESTAMP, nullable=True),
        sa.Column("arrive_time", TIMESTAMP, nullable=True),
        sa.CheckConstraint("account_id <> ''", name=op.f("ck_journey_account_not_empty")),
        sa.CheckConstraint("leave_time IS NOT NULL OR arrive_time IS NOT NULL", name=op.f("ck_journey_has_a_time")),
        sa.ForeignKeyConstraint(["event_id"], [f"{SCHEMA}.event.event_id"], name=op.f("fk_journey_event_id_event")),
        sa.PrimaryKeyConstraint("event_id", "account_id", name=op.f("pk_journey")),
        schema=SCHEMA,
    )
    op.create_index(op.f("ix_journey_account_id"), "journey", ["account_id"], schema=SCHEMA)


def downgrade() -> None:
    op.drop_table("journey", schema=SCHEMA)
