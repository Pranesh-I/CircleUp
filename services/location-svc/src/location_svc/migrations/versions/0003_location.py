"""Sharing sessions, latest positions and pins (CU-067).

Revision: 0003
Revises: 0002
"""
import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

SCHEMA = "location_svc"
OPEN = sa.text("end_time IS NULL")
PLACE = "latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180 AND accuracy_meters >= 0"
VACUUM_SOON = {"autovacuum_vacuum_scale_factor": 0, "autovacuum_vacuum_threshold": 0}


def time(name: str, *, nullable: bool = False, server_default: sa.TextClause | None = None) -> sa.Column:
    return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable, server_default=server_default)


def place() -> list[sa.Column]:
    return [*(sa.Column(name, sa.Double(), nullable=False) for name in ("latitude", "longitude", "accuracy_meters")),
            time("capture_time")]


def upgrade() -> None:
    op.create_table(
        "sharing_session",
        sa.Column("session_id", sa.Uuid(), nullable=False),
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), server_default="ACTIVE", nullable=False),
        time("consent_time"), time("start_time"), time("expire_time"), time("lease_until"), time("end_time", nullable=True),
        sa.CheckConstraint("status IN ('ACTIVE', 'STOPPED', 'EXPIRED', 'REVOKED')", name=op.f("ck_sharing_session_status")),
        sa.CheckConstraint("(status = 'ACTIVE') = (end_time IS NULL)", name=op.f("ck_sharing_session_end_time")),
        sa.CheckConstraint("expire_time > start_time AND expire_time <= start_time + interval '4 hours'",
                           name=op.f("ck_sharing_session_duration")),
        sa.PrimaryKeyConstraint("session_id", name=op.f("pk_sharing_session")),
        schema=SCHEMA,
    )
    op.create_index("uq_sharing_session_active", "sharing_session", ["group_id", "account_id"], unique=True, schema=SCHEMA,
                    postgresql_where=OPEN)
    op.create_index("ix_sharing_session_open_account_id", "sharing_session", ["account_id"], schema=SCHEMA,
                    postgresql_where=OPEN)
    op.create_table(
        "latest_position",
        sa.Column("session_id", sa.Uuid(), nullable=False),
        sa.Column("sequence", sa.BigInteger(), nullable=False),
        *place(),
        time("store_time", server_default=sa.text("now()")),
        sa.CheckConstraint(PLACE, name=op.f("ck_latest_position_place")),
        sa.CheckConstraint("sequence > 0", name=op.f("ck_latest_position_sequence")),
        sa.ForeignKeyConstraint(["session_id"], [f"{SCHEMA}.sharing_session.session_id"], ondelete="CASCADE",
                                name=op.f("fk_latest_position_session_id_sharing_session")),
        sa.PrimaryKeyConstraint("session_id", name=op.f("pk_latest_position")),
        schema=SCHEMA, postgresql_with=VACUUM_SOON,
    )
    op.create_table(
        "location_pin",
        sa.Column("pin_id", sa.Uuid(), nullable=False),
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Text(), nullable=False),
        *place(),
        sa.Column("label", sa.Text(), nullable=False),
        time("create_time"), time("expire_time"),
        sa.CheckConstraint(PLACE, name=op.f("ck_location_pin_place")),
        sa.CheckConstraint("char_length(label) <= 100", name=op.f("ck_location_pin_label")),
        sa.CheckConstraint("expire_time > create_time AND expire_time <= create_time + interval '24 hours'",
                           name=op.f("ck_location_pin_lifetime")),
        sa.PrimaryKeyConstraint("pin_id", name=op.f("pk_location_pin")),
        schema=SCHEMA, postgresql_with=VACUUM_SOON,
    )
    for column in ("group_id", "expire_time"):
        op.create_index(op.f(f"ix_location_pin_{column}"), "location_pin", [column], schema=SCHEMA)


def downgrade() -> None:
    for table in ("location_pin", "latest_position", "sharing_session"):
        op.drop_table(table, schema=SCHEMA)
