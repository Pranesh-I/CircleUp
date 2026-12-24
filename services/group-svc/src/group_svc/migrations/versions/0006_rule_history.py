"""The region of an organization with its rules, and no way to empty the history (CU-058).

Revision: 0006
Revises: 0005
"""
import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None

SCHEMA = "group_svc"


def upgrade() -> None:
    op.add_column("active_rules", sa.Column("region", sa.Text(), nullable=True), schema=SCHEMA)
    op.create_check_constraint(op.f("ck_active_rules_region_of_organization"), "active_rules",
                               "region IS NULL OR scope = 'ORGANIZATION'", schema=SCHEMA)
    # 0003 refuses UPDATE and DELETE. TRUNCATE does not fire row triggers.
    op.execute(f"""
        CREATE TRIGGER rule_revisions_are_kept BEFORE TRUNCATE ON {SCHEMA}.rule_revisions
        FOR EACH STATEMENT EXECUTE FUNCTION {SCHEMA}.refuse_rule_change()""")


def downgrade() -> None:
    op.execute(f"DROP TRIGGER rule_revisions_are_kept ON {SCHEMA}.rule_revisions")
    op.drop_constraint(op.f("ck_active_rules_region_of_organization"), "active_rules", schema=SCHEMA)
    op.drop_column("active_rules", "region", schema=SCHEMA)
