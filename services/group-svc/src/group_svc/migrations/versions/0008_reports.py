"""Reports (CU-063). A closed one can never change again.

Revision: 0008
Revises: 0007
"""
import sqlalchemy as sa
from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None

SCHEMA = "group_svc"
TIMESTAMP = sa.DateTime(timezone=True)


def upgrade() -> None:
    op.create_table(
        "reports",
        sa.Column("report_id", sa.Uuid(), nullable=False),
        sa.Column("subject", sa.Text(), nullable=False),
        sa.Column("subject_id", sa.Text(), nullable=False),
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("reporter_account_id", sa.Text(), nullable=False),
        sa.Column("category", sa.Text(), nullable=False),
        sa.Column("details", sa.Text(), server_default="", nullable=False),
        sa.Column("status", sa.Text(), server_default="OPEN", nullable=False),
        sa.Column("create_time", TIMESTAMP, server_default=sa.text("now()"), nullable=False),
        sa.Column("reviewer_account_id", sa.Text(), nullable=True),
        sa.Column("review_time", TIMESTAMP, nullable=True),
        sa.Column("resolver_account_id", sa.Text(), nullable=True),
        sa.Column("resolve_time", TIMESTAMP, nullable=True),
        sa.Column("resolution", sa.Text(), server_default="", nullable=False),
        sa.CheckConstraint("subject IN ('ACCOUNT', 'GROUP', 'PHOTO', 'EVENT') AND subject_id <> ''",
                           name=op.f("ck_reports_subject_known")),
        sa.CheckConstraint("category IN ('HARASSMENT', 'INAPPROPRIATE_CONTENT', 'SPAM', 'SAFETY', 'OTHER')",
                           name=op.f("ck_reports_category_known")),
        sa.CheckConstraint("status IN ('OPEN', 'REVIEWING', 'RESOLVED', 'DISMISSED')", name=op.f("ck_reports_status_known")),
        sa.CheckConstraint("status <> 'REVIEWING' OR (reviewer_account_id IS NOT NULL AND review_time IS NOT NULL)",
                           name=op.f("ck_reports_review_complete")),
        sa.CheckConstraint("(status IN ('RESOLVED', 'DISMISSED')) = (resolve_time IS NOT NULL)"
                           " AND (resolve_time IS NULL) = (resolver_account_id IS NULL)"
                           " AND (resolve_time IS NULL) = (resolution = '')", name=op.f("ck_reports_resolution_complete")),
        sa.ForeignKeyConstraint(["group_id"], [f"{SCHEMA}.groups.group_id"], name=op.f("fk_reports_group_id_groups")),
        sa.PrimaryKeyConstraint("report_id", name=op.f("pk_reports")),
        schema=SCHEMA,
    )
    op.create_index("uq_reports_open", "reports", ["reporter_account_id", "group_id", "subject", "subject_id"], unique=True,
                    schema=SCHEMA, postgresql_where=sa.text("resolve_time IS NULL"))
    op.create_index(op.f("ix_reports_create_time_report_id"), "reports", ["create_time", "report_id"], schema=SCHEMA)
    op.create_index(op.f("ix_reports_group_id"), "reports", ["group_id"], schema=SCHEMA)
    op.execute(f"""
        CREATE FUNCTION {SCHEMA}.keep_report_status() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF OLD.resolve_time IS NOT NULL OR (NEW.status = 'OPEN' AND OLD.status <> 'OPEN') THEN
                RAISE EXCEPTION 'a report cannot be reopened' USING ERRCODE = 'restrict_violation';
            END IF;
            RETURN NEW;
        END $$""")
    op.execute(f"""
        CREATE TRIGGER reports_are_not_reopened BEFORE UPDATE ON {SCHEMA}.reports
        FOR EACH ROW EXECUTE FUNCTION {SCHEMA}.keep_report_status()""")


def downgrade() -> None:
    op.drop_table("reports", schema=SCHEMA)
    op.execute(f"DROP FUNCTION {SCHEMA}.keep_report_status()")
