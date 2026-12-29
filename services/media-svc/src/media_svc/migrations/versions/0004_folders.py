"""Folders for the photos of an album (CU-231).

Only adds a table and columns that may be empty, so the version of the service from before still works with it.

Revision: 0004
Revises: 0003
"""
import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None

SCHEMA = "media_svc"
TIMESTAMP = sa.DateTime(timezone=True)


def upgrade() -> None:
    op.create_table(
        "folder",
        sa.Column("folder_id", sa.Uuid(), nullable=False),
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("creator_account_id", sa.Text(), nullable=True),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("create_time", TIMESTAMP, server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("creator_account_id <> ''", name=op.f("ck_folder_creator_not_empty")),
        sa.CheckConstraint("char_length(name) BETWEEN 1 AND 60", name=op.f("ck_folder_name_length")),
        sa.ForeignKeyConstraint(["group_id"], [f"{SCHEMA}.album.group_id"], name=op.f("fk_folder_group_id_album")),
        sa.PrimaryKeyConstraint("folder_id", name=op.f("pk_folder")),
        schema=SCHEMA,
    )
    op.create_index("uq_folder_group_id_name", "folder", ["group_id", sa.text("lower(name)")], unique=True, schema=SCHEMA)
    op.create_index(op.f("ix_folder_creator_account_id"), "folder", ["creator_account_id"], schema=SCHEMA)
    for table in ("upload", "photo"):
        op.add_column(table, sa.Column("folder_id", sa.Uuid(), nullable=True), schema=SCHEMA)
        op.create_foreign_key(op.f(f"fk_{table}_folder_id_folder"), table, "folder", ["folder_id"], ["folder_id"],
                              source_schema=SCHEMA, referent_schema=SCHEMA, ondelete="SET NULL")
    op.create_index(op.f("ix_upload_folder_id"), "upload", ["folder_id"], schema=SCHEMA)
    op.create_index(op.f("ix_photo_folder_id_create_time_photo_id"), "photo", ["folder_id", "create_time", "photo_id"],
                    schema=SCHEMA)


def downgrade() -> None:
    op.drop_index(op.f("ix_photo_folder_id_create_time_photo_id"), table_name="photo", schema=SCHEMA)
    op.drop_index(op.f("ix_upload_folder_id"), table_name="upload", schema=SCHEMA)
    for table in ("photo", "upload"):
        op.drop_constraint(op.f(f"fk_{table}_folder_id_folder"), table, schema=SCHEMA, type_="foreignkey")
        op.drop_column(table, "folder_id", schema=SCHEMA)
    op.drop_table("folder", schema=SCHEMA)
