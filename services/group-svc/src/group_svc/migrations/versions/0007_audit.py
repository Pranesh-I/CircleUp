"""The audit log (CU-060). Nothing can change or delete an entry.

Revision: 0007
Revises: 0006
"""
import sqlalchemy as sa
from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None

SCHEMA = "group_svc"


def upgrade() -> None:
    op.create_table(
        "audit_entries",
        sa.Column("entry_id", sa.Uuid(), nullable=False),
        sa.Column("operation", sa.Text(), nullable=False),
        sa.Column("actor_account_id", sa.Text(), nullable=False),
        sa.Column("target_id", sa.Text(), nullable=False),
        sa.Column("reason", sa.Text(), server_default="", nullable=False),
        sa.Column("create_time", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("producer", sa.Text(), nullable=False),
        sa.Column("report_id", sa.Text(), server_default="", nullable=False),
        sa.Column("group_id", sa.Text(), server_default="", nullable=False),
        sa.Column("organization_ids", sa.ARRAY(sa.Text()), server_default="{}", nullable=False),
        sa.CheckConstraint("operation <> '' AND actor_account_id <> '' AND target_id <> ''",
                           name=op.f("ck_audit_entries_complete")),
        sa.PrimaryKeyConstraint("entry_id", name=op.f("pk_audit_entries")),
        schema=SCHEMA,
    )
    op.create_index(op.f("ix_audit_entries_create_time_entry_id"), "audit_entries", ["create_time", "entry_id"], schema=SCHEMA)
    op.create_index(op.f("ix_audit_entries_target_id"), "audit_entries", ["target_id"], schema=SCHEMA)
    op.create_index(op.f("ix_audit_entries_organization_ids"), "audit_entries", ["organization_ids"], schema=SCHEMA,
                    postgresql_using="gin")
    op.execute(f"""
        CREATE FUNCTION {SCHEMA}.refuse_audit_change() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            RAISE EXCEPTION 'audit entries are immutable' USING ERRCODE = 'restrict_violation';
        END $$""")
    op.execute(f"""
        CREATE TRIGGER audit_entries_are_immutable BEFORE UPDATE OR DELETE ON {SCHEMA}.audit_entries
        FOR EACH ROW EXECUTE FUNCTION {SCHEMA}.refuse_audit_change()""")
    op.execute(f"""
        CREATE TRIGGER audit_entries_are_kept BEFORE TRUNCATE ON {SCHEMA}.audit_entries
        FOR EACH STATEMENT EXECUTE FUNCTION {SCHEMA}.refuse_audit_change()""")


def downgrade() -> None:
    op.drop_table("audit_entries", schema=SCHEMA)
    op.execute(f"DROP FUNCTION {SCHEMA}.refuse_audit_change()")
