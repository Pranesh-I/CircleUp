"""Invitations to an address, their limits, and stored requests to other services (CU-054).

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

SCHEMA = "group_svc"
TIMESTAMP = sa.DateTime(timezone=True)


def upgrade() -> None:
    op.create_table(
        "job",
        sa.Column("job_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("key", sa.Text(), nullable=False),
        sa.Column("payload", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("due_time", TIMESTAMP, nullable=False),
        sa.Column("next_attempt_time", TIMESTAMP, nullable=False),
        sa.Column("attempts", sa.Integer(), server_default="0", nullable=False),
        sa.Column("create_time", TIMESTAMP, server_default=sa.text("now()"), nullable=False),
        sa.Column("finish_time", TIMESTAMP, nullable=True),
        sa.PrimaryKeyConstraint("job_id", name=op.f("pk_job")),
        sa.UniqueConstraint("name", "key", name=op.f("uq_job_name_key")),
        schema=SCHEMA,
    )
    op.create_index(op.f("ix_job_next_attempt_time"), "job", ["next_attempt_time"], schema=SCHEMA,
                    postgresql_where=sa.text("finish_time IS NULL"))
    op.create_table(
        "invitation_attempts",
        sa.Column("attempt_id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Text(), nullable=False),
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("create_time", TIMESTAMP, server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["group_id"], [f"{SCHEMA}.groups.group_id"],
                                name=op.f("fk_invitation_attempts_group_id_groups")),
        sa.PrimaryKeyConstraint("attempt_id", name=op.f("pk_invitation_attempts")),
        schema=SCHEMA,
    )
    for column in ("account_id", "group_id"):
        op.create_index(op.f(f"ix_invitation_attempts_{column}_create_time"), "invitation_attempts",
                        [column, "create_time"], schema=SCHEMA)

    op.alter_column("invitations", "token_hash", existing_type=sa.LargeBinary(), nullable=True, schema=SCHEMA)
    op.add_column("invitations", sa.Column("contact_reference", sa.LargeBinary(), nullable=True), schema=SCHEMA)
    op.add_column("invitations", sa.Column("address", sa.Text(), nullable=True), schema=SCHEMA)
    op.add_column("invitations", sa.Column("address_hint", sa.Text(), nullable=True), schema=SCHEMA)
    op.drop_constraint(op.f("ck_invitations_channel_known"), "invitations", schema=SCHEMA)
    for name, condition in {
        "channel_known": "channel IN ('LINK', 'EMAIL', 'PHONE')",
        "credential_matches_channel":
            "(channel = 'LINK') = (token_hash IS NOT NULL) AND (channel = 'LINK') = (address_hint IS NULL)",
        "contact_only_while_pending":
            "(status = 'PENDING' AND channel <> 'LINK') OR (contact_reference IS NULL AND address IS NULL)",
        "reference_length": "octet_length(contact_reference) = 32",
    }.items():
        op.create_check_constraint(op.f(f"ck_invitations_{name}"), "invitations", condition, schema=SCHEMA)
    op.create_unique_constraint(op.f("uq_invitations_group_id_contact_reference"), "invitations",
                                ["group_id", "contact_reference"], schema=SCHEMA)


def downgrade() -> None:
    # The older version cannot represent these.
    op.execute(f"DELETE FROM {SCHEMA}.invitations WHERE channel <> 'LINK'")  # noqa: S608 - SCHEMA is a constant above
    op.drop_constraint(op.f("uq_invitations_group_id_contact_reference"), "invitations", schema=SCHEMA)
    for name in ("reference_length", "contact_only_while_pending", "credential_matches_channel", "channel_known"):
        op.drop_constraint(op.f(f"ck_invitations_{name}"), "invitations", schema=SCHEMA)
    op.create_check_constraint(op.f("ck_invitations_channel_known"), "invitations", "channel IN ('LINK')", schema=SCHEMA)
    for column in ("address_hint", "address", "contact_reference"):
        op.drop_column("invitations", column, schema=SCHEMA)
    op.alter_column("invitations", "token_hash", existing_type=sa.LargeBinary(), nullable=False, schema=SCHEMA)
    op.drop_table("invitation_attempts", schema=SCHEMA)
    op.drop_table("job", schema=SCHEMA)
