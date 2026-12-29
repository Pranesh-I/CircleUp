"""SQLAlchemy models owned by media-svc. Migrations are generated from this metadata."""
from __future__ import annotations

import datetime as dt
import enum
import uuid
from typing import TYPE_CHECKING

from sqlalchemy import BigInteger, CheckConstraint, DateTime, ForeignKey, Index, Integer, LargeBinary, Text, func, text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from circleup_db import service_base
from circleup_events import Jobs, Messaging

if TYPE_CHECKING:
    class Base(DeclarativeBase):
        pass
else:
    Base = service_base("media_svc")
#: Outbox and inbox. Call ``messaging.publish(session, payload)`` inside a transaction.
messaging = Messaging(Base.metadata)
#: Timed jobs. Call ``jobs.schedule(session, ...)`` inside a transaction.
jobs = Jobs(Base.metadata)

CAPTION_LENGTH = 500
FOLDER_NAME_LENGTH = 60
TIMESTAMP = DateTime(timezone=True)


class UploadState(enum.StrEnum):
    PENDING = "PENDING"
    COMPLETED = "COMPLETED"
    REJECTED = "REJECTED"
    ABORTED = "ABORTED"
    EXPIRED = "EXPIRED"


class Album(Base):
    """A group's album and its storage. Lock this row before changing anything that counts towards the quota."""

    __tablename__ = "album"

    group_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    #: Validated originals. Thumbnails do not count.
    used_bytes: Mapped[int] = mapped_column(BigInteger, server_default="0")
    #: Uploads that are still PENDING.
    reserved_bytes: Mapped[int] = mapped_column(BigInteger, server_default="0")
    create_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP, server_default=func.now())

    __table_args__ = (
        CheckConstraint("used_bytes >= 0", name="used_not_negative"),
        CheckConstraint("reserved_bytes >= 0", name="reserved_not_negative"),
    )


class Folder(Base):
    """Photos of an album that belong together (CU-231). Changed only with the album locked."""

    __tablename__ = "folder"

    folder_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    group_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("album.group_id"))
    #: NULL after the creator deleted their account.
    creator_account_id: Mapped[str | None] = mapped_column(Text)
    name: Mapped[str] = mapped_column(Text)
    create_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP, server_default=func.now())

    __table_args__ = (
        CheckConstraint("creator_account_id <> ''", name="creator_not_empty"),
        CheckConstraint(f"char_length(name) BETWEEN 1 AND {FOLDER_NAME_LENGTH}", name="name_length"),
        Index("uq_folder_group_id_name", "group_id", text("lower(name)"), unique=True),
        Index(None, "creator_account_id"),
    )


class Upload(Base):
    """A reservation: what a member announced, and what became of it."""

    __tablename__ = "upload"

    #: Also the ID of the photo that it becomes.
    upload_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    group_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("album.group_id"))
    account_id: Mapped[str] = mapped_column(Text)
    state: Mapped[str] = mapped_column(Text, server_default=UploadState.PENDING.value)
    #: Why it was rejected: an ErrorReason name without its prefix.
    reject_reason: Mapped[str | None] = mapped_column(Text)
    content_type: Mapped[str] = mapped_column(Text)
    byte_size: Mapped[int] = mapped_column(BigInteger)
    sha256: Mapped[bytes] = mapped_column(LargeBinary)
    caption: Mapped[str] = mapped_column(Text, server_default="")
    #: Where the photo goes. NULL for no folder, or once the folder is deleted.
    folder_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("folder.folder_id", ondelete="SET NULL"))
    create_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP, server_default=func.now())
    #: From here on the reservation is void. A little after the signed link ends.
    expire_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP)

    __table_args__ = (
        CheckConstraint(f"state IN ({', '.join(repr(s.value) for s in UploadState)})", name="state_known"),
        CheckConstraint("(state = 'REJECTED') = (reject_reason IS NOT NULL)", name="rejection_has_reason"),
        CheckConstraint("account_id <> ''", name="account_not_empty"),
        CheckConstraint("byte_size > 0", name="size_positive"),
        CheckConstraint("octet_length(sha256) = 32", name="sha256_length"),
        CheckConstraint(f"char_length(caption) <= {CAPTION_LENGTH}", name="caption_length"),
        Index(None, "group_id"),
        Index(None, "folder_id"),
    )


class Photo(Base):
    """A validated photo in the album. Nothing else is ever listed."""

    __tablename__ = "photo"

    photo_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    group_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("album.group_id"))
    uploader_account_id: Mapped[str] = mapped_column(Text)
    #: Found in the stored bytes, not taken from the client.
    content_type: Mapped[str] = mapped_column(Text)
    byte_size: Mapped[int] = mapped_column(BigInteger)
    width: Mapped[int] = mapped_column(Integer)
    height: Mapped[int] = mapped_column(Integer)
    caption: Mapped[str] = mapped_column(Text, server_default="")
    folder_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("folder.folder_id", ondelete="SET NULL"))
    create_time: Mapped[dt.datetime] = mapped_column(TIMESTAMP, server_default=func.now())
    #: When the thumbnail was stored. NULL until then.
    thumbnail_time: Mapped[dt.datetime | None] = mapped_column(TIMESTAMP)

    __table_args__ = (
        CheckConstraint("uploader_account_id <> ''", name="uploader_not_empty"),
        CheckConstraint("content_type IN ('image/jpeg', 'image/png', 'image/webp')", name="content_type_known"),
        CheckConstraint("byte_size > 0", name="size_positive"),
        CheckConstraint("width > 0 AND height > 0", name="dimensions_positive"),
        CheckConstraint(f"char_length(caption) <= {CAPTION_LENGTH}", name="caption_length"),
        # An album page, newest first; read backwards.
        Index(None, "group_id", "create_time", "photo_id"),
        Index(None, "uploader_account_id"),
        Index(None, "folder_id", "create_time", "photo_id"),
    )
