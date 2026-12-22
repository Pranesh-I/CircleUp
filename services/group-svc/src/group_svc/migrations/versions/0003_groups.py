"""Groups, memberships and invitations (CU-032).

Revision: 0003
Revises: 0002
"""
import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

SCHEMA = "group_svc"
TIMESTAMP = sa.DateTime(timezone=True)


def upgrade() -> None:
    op.create_table(
        "groups",
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), server_default="", nullable=False),
        sa.Column("region", sa.Text(), nullable=False),
        sa.Column("organization_id", sa.Text(), nullable=True),
        sa.Column("owner_membership_id", sa.Uuid(), nullable=False),
        sa.Column("create_time", TIMESTAMP, server_default=sa.text("now()"), nullable=False),
        sa.Column("activate_time", TIMESTAMP, nullable=True),
        sa.Column("suspend_time", TIMESTAMP, nullable=True),
        sa.Column("close_time", TIMESTAMP, nullable=True),
        sa.Column("version", sa.BigInteger(), server_default="1", nullable=False),
        sa.Column("owner_required", sa.Boolean(), sa.Computed("close_time IS NULL OR NULL::boolean", persisted=True), nullable=True),
        sa.CheckConstraint("char_length(name) BETWEEN 1 AND 100", name=op.f("ck_groups_name_length")),
        sa.CheckConstraint("char_length(description) <= 1000", name=op.f("ck_groups_description_length")),
        sa.CheckConstraint("region <> ''", name=op.f("ck_groups_region_known")),
        sa.CheckConstraint("organization_id <> ''", name=op.f("ck_groups_organization_not_empty")),
        sa.CheckConstraint("version > 0", name=op.f("ck_groups_version_positive")),
        sa.PrimaryKeyConstraint("group_id", name=op.f("pk_groups")),
        schema=SCHEMA,
    )
    op.create_table(
        "memberships",
        sa.Column("membership_id", sa.Uuid(), nullable=False),
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Text(), nullable=False),
        sa.Column("join_time", TIMESTAMP, server_default=sa.text("now()"), nullable=False),
        sa.Column("end_time", TIMESTAMP, nullable=True),
        sa.Column("active", sa.Boolean(), sa.Computed("end_time IS NULL", persisted=True), nullable=False),
        sa.CheckConstraint("account_id <> ''", name=op.f("ck_memberships_account_not_empty")),
        sa.CheckConstraint("end_time >= join_time", name=op.f("ck_memberships_ends_after_join")),
        sa.ForeignKeyConstraint(["group_id"], [f"{SCHEMA}.groups.group_id"], name=op.f("fk_memberships_group_id_groups")),
        sa.PrimaryKeyConstraint("membership_id", name=op.f("pk_memberships")),
        sa.UniqueConstraint("membership_id", "group_id", "active", name=op.f("uq_memberships_membership_id_group_id_active")),
        schema=SCHEMA,
    )
    op.create_index("uq_memberships_current", "memberships", ["group_id", "account_id"], unique=True, schema=SCHEMA,
                    postgresql_where=sa.text("end_time IS NULL"))
    op.create_index(op.f("ix_memberships_account_id_group_id"), "memberships", ["account_id", "group_id"], schema=SCHEMA)
    op.create_foreign_key(
        "fk_groups_owner_memberships", "groups", "memberships",
        ["owner_membership_id", "group_id", "owner_required"], ["membership_id", "group_id", "active"],
        source_schema=SCHEMA, referent_schema=SCHEMA, deferrable=True, initially="DEFERRED")
    op.create_table(
        "invitations",
        sa.Column("invitation_id", sa.Uuid(), nullable=False),
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("inviter_account_id", sa.Text(), nullable=False),
        sa.Column("channel", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), server_default="PENDING", nullable=False),
        sa.Column("token_hash", sa.LargeBinary(), nullable=False),
        sa.Column("create_time", TIMESTAMP, server_default=sa.text("now()"), nullable=False),
        sa.Column("expire_time", TIMESTAMP, nullable=False),
        sa.Column("responder_account_id", sa.Text(), nullable=True),
        sa.Column("respond_time", TIMESTAMP, nullable=True),
        sa.CheckConstraint("channel IN ('LINK')", name=op.f("ck_invitations_channel_known")),
        sa.CheckConstraint("status IN ('PENDING', 'ACCEPTED', 'DECLINED', 'REVOKED')", name=op.f("ck_invitations_status_known")),
        sa.CheckConstraint("octet_length(token_hash) = 32", name=op.f("ck_invitations_token_is_sha256")),
        sa.CheckConstraint("expire_time > create_time", name=op.f("ck_invitations_expires_after_creation")),
        sa.CheckConstraint("(status IN ('ACCEPTED', 'DECLINED')) = (responder_account_id IS NOT NULL)"
                           " AND (responder_account_id IS NULL) = (respond_time IS NULL)",
                           name=op.f("ck_invitations_response_complete")),
        sa.ForeignKeyConstraint(["group_id"], [f"{SCHEMA}.groups.group_id"], name=op.f("fk_invitations_group_id_groups")),
        sa.PrimaryKeyConstraint("invitation_id", name=op.f("pk_invitations")),
        sa.UniqueConstraint("token_hash", name=op.f("uq_invitations_token_hash")),
        schema=SCHEMA,
    )
    op.create_index(op.f("ix_invitations_group_id"), "invitations", ["group_id"], schema=SCHEMA)


def downgrade() -> None:
    op.drop_table("invitations", schema=SCHEMA)
    op.drop_constraint("fk_groups_owner_memberships", "groups", schema=SCHEMA, type_="foreignkey")
    op.drop_table("memberships", schema=SCHEMA)
    op.drop_table("groups", schema=SCHEMA)
