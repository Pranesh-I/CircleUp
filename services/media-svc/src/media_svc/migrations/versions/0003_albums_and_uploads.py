"""Albums, photos, upload reservations and timed jobs (CU-075).

Revision: 0003
Revises: 0002
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

SCHEMA = "media_svc"
TIMESTAMP = sa.DateTime(timezone=True)


def upgrade() -> None:
    op.create_table(
        "album",
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("used_bytes", sa.BigInteger(), server_default="0", nullable=False),
        sa.Column("reserved_bytes", sa.BigInteger(), server_default="0", nullable=False),
        sa.Column("create_time", TIMESTAMP, server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("used_bytes >= 0", name=op.f("ck_album_used_not_negative")),
        sa.CheckConstraint("reserved_bytes >= 0", name=op.f("ck_album_reserved_not_negative")),
        sa.PrimaryKeyConstraint("group_id", name=op.f("pk_album")),
        schema=SCHEMA,
    )
    op.create_table(
        "upload",
        sa.Column("upload_id", sa.Uuid(), nullable=False),
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Text(), nullable=False),
        sa.Column("state", sa.Text(), server_default="PENDING", nullable=False),
        sa.Column("reject_reason", sa.Text(), nullable=True),
        sa.Column("content_type", sa.Text(), nullable=False),
        sa.Column("byte_size", sa.BigInteger(), nullable=False),
        sa.Column("sha256", sa.LargeBinary(), nullable=False),
        sa.Column("caption", sa.Text(), server_default="", nullable=False),
        sa.Column("create_time", TIMESTAMP, server_default=sa.text("now()"), nullable=False),
        sa.Column("expire_time", TIMESTAMP, nullable=False),
        sa.CheckConstraint("state IN ('PENDING', 'COMPLETED', 'REJECTED', 'ABORTED', 'EXPIRED')", name=op.f("ck_upload_state_known")),
        sa.CheckConstraint("(state = 'REJECTED') = (reject_reason IS NOT NULL)", name=op.f("ck_upload_rejection_has_reason")),
        sa.CheckConstraint("account_id <> ''", name=op.f("ck_upload_account_not_empty")),
        sa.CheckConstraint("byte_size > 0", name=op.f("ck_upload_size_positive")),
        sa.CheckConstraint("octet_length(sha256) = 32", name=op.f("ck_upload_sha256_length")),
        sa.CheckConstraint("char_length(caption) <= 500", name=op.f("ck_upload_caption_length")),
        sa.ForeignKeyConstraint(["group_id"], [f"{SCHEMA}.album.group_id"], name=op.f("fk_upload_group_id_album")),
        sa.PrimaryKeyConstraint("upload_id", name=op.f("pk_upload")),
        schema=SCHEMA,
    )
    op.create_index(op.f("ix_upload_group_id"), "upload", ["group_id"], schema=SCHEMA)
    op.create_table(
        "photo",
        sa.Column("photo_id", sa.Uuid(), nullable=False),
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("uploader_account_id", sa.Text(), nullable=False),
        sa.Column("content_type", sa.Text(), nullable=False),
        sa.Column("byte_size", sa.BigInteger(), nullable=False),
        sa.Column("width", sa.Integer(), nullable=False),
        sa.Column("height", sa.Integer(), nullable=False),
        sa.Column("caption", sa.Text(), server_default="", nullable=False),
        sa.Column("create_time", TIMESTAMP, server_default=sa.text("now()"), nullable=False),
        sa.Column("thumbnail_time", TIMESTAMP, nullable=True),
        sa.CheckConstraint("uploader_account_id <> ''", name=op.f("ck_photo_uploader_not_empty")),
        sa.CheckConstraint("content_type IN ('image/jpeg', 'image/png', 'image/webp')", name=op.f("ck_photo_content_type_known")),
        sa.CheckConstraint("byte_size > 0", name=op.f("ck_photo_size_positive")),
        sa.CheckConstraint("width > 0 AND height > 0", name=op.f("ck_photo_dimensions_positive")),
        sa.CheckConstraint("char_length(caption) <= 500", name=op.f("ck_photo_caption_length")),
        sa.ForeignKeyConstraint(["group_id"], [f"{SCHEMA}.album.group_id"], name=op.f("fk_photo_group_id_album")),
        sa.PrimaryKeyConstraint("photo_id", name=op.f("pk_photo")),
        schema=SCHEMA,
    )
    op.create_index(op.f("ix_photo_group_id_create_time_photo_id"), "photo", ["group_id", "create_time", "photo_id"], schema=SCHEMA)
    op.create_index(op.f("ix_photo_uploader_account_id"), "photo", ["uploader_account_id"], schema=SCHEMA)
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


def downgrade() -> None:
    op.drop_table("job", schema=SCHEMA)
    op.drop_table("photo", schema=SCHEMA)
    op.drop_table("upload", schema=SCHEMA)
    op.drop_table("album", schema=SCHEMA)
