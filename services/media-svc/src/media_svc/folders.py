"""Folders of an album (CU-231). A photo is in one of them or in none, and always in the album.

Every change waits for the album's lock, like everything else that changes it.
"""
from __future__ import annotations

import unicodedata
import uuid

from google.protobuf.timestamp_pb2 import Timestamp
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.common.v1 import actions_pb2
from circleup.media.v1 import media_pb2 as m
from circleup.media.v1 import media_pb2_grpc
from circleup_grpc import AlreadyExists, InvalidArgument, NotFound, PermissionDenied, ResourceExhausted, current_actor

from . import store
from .app import Dependencies
from .group import Access
from .models import FOLDER_NAME_LENGTH, Folder, Photo

MOST_FOLDERS, MOST_PHOTOS = 100, 100


def chosen(folder_id: str) -> uuid.UUID | None:
    """A folder that a request names, or none."""
    found = store.parse_id(folder_id) if folder_id else None
    if folder_id and found is None:
        raise store.no_folder()
    return found


def _name(value: str) -> str:
    name = unicodedata.normalize("NFC", value).strip()
    if not 1 <= len(name) <= FOLDER_NAME_LENGTH or not name.isprintable():
        raise InvalidArgument(f"name must be 1 to {FOLDER_NAME_LENGTH} printable characters")
    return name


async def _require_free(session: AsyncSession, group_id: uuid.UUID, name: str, but: uuid.UUID | None = None) -> None:
    if await session.scalar(select(Folder.folder_id).where(
            Folder.group_id == group_id, func.lower(Folder.name) == func.lower(name), Folder.folder_id.is_distinct_from(but))):
        raise AlreadyExists("There is already a folder with this name")


async def _message(session: AsyncSession, folder: Folder) -> m.Folder:
    count = await session.scalar(select(func.count()).select_from(Photo).where(Photo.folder_id == folder.folder_id))
    return _folder(folder, count or 0)


def _folder(folder: Folder, count: int) -> m.Folder:
    created = Timestamp()
    created.FromDatetime(folder.create_time)
    return m.Folder(folder_id=str(folder.folder_id), group_id=str(folder.group_id), name=folder.name,
                    creator_account_id=folder.creator_account_id or "", photo_count=count, create_time=created)


async def _own(session: AsyncSession, request: m.RenameFolderRequest | m.DeleteFolderRequest, access: Access) -> Folder:
    """The folder, with its album locked, if the caller created it or owns the group."""
    album = await store.lock_album(session, uuid.UUID(request.group_id))
    folder = await store.folder_in(session, album.group_id, chosen(request.folder_id)) if album else None
    if folder is None:
        raise store.no_folder()
    if not access.is_owner and folder.creator_account_id != current_actor().account_id:
        raise PermissionDenied("Only the folder's creator or the group's owner may do this")
    return folder


class FolderMethods(media_pb2_grpc.MediaServiceServicer):
    _deps: Dependencies

    async def CreateFolder(self, request, context):
        account_id, name = current_actor().account_id, _name(request.name)
        await self._deps.group.authorize(account_id, request.group_id, actions_pb2.ACTION_PHOTO_UPLOAD)
        async with self._deps.sessions.begin() as session:
            album = await store.open_album(session, uuid.UUID(request.group_id))
            await _require_free(session, album.group_id, name)
            if (await session.scalar(select(func.count()).select_from(Folder).where(
                    Folder.group_id == album.group_id)) or 0) >= MOST_FOLDERS:
                raise ResourceExhausted(f"A group can have at most {MOST_FOLDERS} folders")
            folder = Folder(folder_id=uuid.uuid4(), group_id=album.group_id, creator_account_id=account_id, name=name,
                            create_time=store.now())
            session.add(folder)
            await session.flush()
            return m.CreateFolderResponse(folder=_folder(folder, 0))

    async def ListFolders(self, request, context):
        await self._deps.group.authorize(current_actor().account_id, request.group_id, actions_pb2.ACTION_PHOTO_VIEW)
        async with self._deps.sessions() as session:
            rows = await session.execute(
                select(Folder, func.count(Photo.photo_id)).outerjoin(Photo, Photo.folder_id == Folder.folder_id)
                .where(Folder.group_id == uuid.UUID(request.group_id)).group_by(Folder.folder_id)
                .order_by(func.lower(Folder.name)))
            return m.ListFoldersResponse(folders=[_folder(folder, count) for folder, count in rows])

    async def RenameFolder(self, request, context):
        name, access = _name(request.name), await self._tidy(request.group_id)
        async with self._deps.sessions.begin() as session:
            folder = await _own(session, request, access)
            await _require_free(session, folder.group_id, name, folder.folder_id)
            folder.name = name
            await session.flush()
            return m.RenameFolderResponse(folder=await _message(session, folder))

    async def DeleteFolder(self, request, context):
        access = await self._tidy(request.group_id)
        async with self._deps.sessions.begin() as session:
            # The database takes its photos and running uploads out of it.
            await session.delete(await _own(session, request, access))
        return m.DeleteFolderResponse()

    async def _tidy(self, group_id: str) -> Access:
        # Not PHOTO_UPLOAD: tidying up stays possible when adding no longer is.
        return await self._deps.group.authorize(current_actor().account_id, group_id, actions_pb2.ACTION_PHOTO_DELETE)

    async def MovePhotos(self, request, context):
        account_id, folder_id = current_actor().account_id, chosen(request.folder_id)
        wanted = {store.parse_id(photo_id) for photo_id in request.photo_ids}
        if not 1 <= len(request.photo_ids) <= MOST_PHOTOS:
            raise InvalidArgument(f"photo_ids must name 1 to {MOST_PHOTOS} photos")
        access = await self._deps.group.authorize(account_id, request.group_id, actions_pb2.ACTION_PHOTO_UPLOAD)
        async with self._deps.sessions.begin() as session:
            album = await store.open_album(session, uuid.UUID(request.group_id))
            if folder_id and await store.folder_in(session, album.group_id, folder_id) is None:
                raise store.no_folder()
            uploaders = list(await session.scalars(select(Photo.uploader_account_id).where(
                Photo.group_id == album.group_id, Photo.photo_id.in_(wanted - {None}))))
            if len(uploaders) != len(wanted):
                raise NotFound("No such photo")
            if not access.is_owner and set(uploaders) != {account_id}:
                raise PermissionDenied("Only the uploader or the group's owner may move this photo")
            await session.execute(update(Photo).where(Photo.photo_id.in_(wanted)).values(folder_id=folder_id)
                                  .execution_options(synchronize_session=False))
        return m.MovePhotosResponse()
