"""The database refuses what must never be true (CU-075). circleup-db tests the migration itself."""
from __future__ import annotations

import datetime as dt
import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from media_svc.models import Album, Photo, Upload


async def album(session) -> uuid.UUID:
    group_id = uuid.uuid4()
    session.add(Album(group_id=group_id))
    await session.flush()
    return group_id


def upload(group, **values) -> Upload:
    return Upload(**({"upload_id": uuid.uuid4(), "group_id": group, "account_id": "a", "content_type": "image/png",
                      "byte_size": 1, "sha256": bytes(32), "expire_time": dt.datetime.now(dt.timezone.utc)} | values))


def photo(group, **values) -> Photo:
    return Photo(**({"photo_id": uuid.uuid4(), "group_id": group, "uploader_account_id": "a", "content_type": "image/png",
                     "byte_size": 1, "width": 1, "height": 1} | values))


async def test_defaults(db_session):
    group_id = await album(db_session)
    new, picture = upload(group_id), photo(group_id)
    db_session.add_all([new, picture])
    await db_session.flush()
    await db_session.refresh(new)
    await db_session.refresh(picture)
    assert (new.state, new.reject_reason, new.caption) == ("PENDING", None, "")
    assert picture.thumbnail_time is None and picture.create_time


@pytest.mark.parametrize("column", ["used_bytes", "reserved_bytes"])
async def test_the_quota_never_becomes_negative(db_session, column):
    group_id = await album(db_session)
    with pytest.raises(IntegrityError, match="not_negative"):
        await db_session.execute(text(f"UPDATE album SET {column} = -1 WHERE group_id = :g"), {"g": group_id})


@pytest.mark.parametrize("values", [
    {"state": "OTHER"}, {"state": "REJECTED"}, {"reject_reason": "X"}, {"account_id": ""}, {"byte_size": 0},
    {"sha256": bytes(31)}, {"caption": "x" * 501}, {"group_id": uuid.UUID(int=0)},
], ids=lambda v: next(iter(v)))
async def test_impossible_uploads(db_session, values):
    db_session.add(upload(await album(db_session), **values))
    with pytest.raises(IntegrityError):
        await db_session.flush()


@pytest.mark.parametrize("values", [
    {"uploader_account_id": ""}, {"content_type": "image/gif"}, {"byte_size": 0}, {"width": 0}, {"caption": "x" * 501},
    {"group_id": uuid.UUID(int=0)},
], ids=lambda v: next(iter(v)))
async def test_impossible_photos(db_session, values):
    db_session.add(photo(await album(db_session), **values))
    with pytest.raises(IntegrityError):
        await db_session.flush()
