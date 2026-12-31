import datetime

from circleup.common.v1 import options_pb2 as _options_pb2
from google.protobuf import timestamp_pb2 as _timestamp_pb2
from google.protobuf.internal import containers as _containers
from google.protobuf.internal import enum_type_wrapper as _enum_type_wrapper
from google.protobuf import descriptor as _descriptor
from google.protobuf import message as _message
from collections.abc import Iterable as _Iterable, Mapping as _Mapping
from typing import ClassVar as _ClassVar, Optional as _Optional, Union as _Union

DESCRIPTOR: _descriptor.FileDescriptor

class PhotoStatus(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    PHOTO_STATUS_UNSPECIFIED: _ClassVar[PhotoStatus]
    PHOTO_STATUS_PROCESSING: _ClassVar[PhotoStatus]
    PHOTO_STATUS_READY: _ClassVar[PhotoStatus]
    PHOTO_STATUS_REJECTED: _ClassVar[PhotoStatus]

class PhotoVariant(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    PHOTO_VARIANT_UNSPECIFIED: _ClassVar[PhotoVariant]
    PHOTO_VARIANT_ORIGINAL: _ClassVar[PhotoVariant]
    PHOTO_VARIANT_THUMBNAIL: _ClassVar[PhotoVariant]
PHOTO_STATUS_UNSPECIFIED: PhotoStatus
PHOTO_STATUS_PROCESSING: PhotoStatus
PHOTO_STATUS_READY: PhotoStatus
PHOTO_STATUS_REJECTED: PhotoStatus
PHOTO_VARIANT_UNSPECIFIED: PhotoVariant
PHOTO_VARIANT_ORIGINAL: PhotoVariant
PHOTO_VARIANT_THUMBNAIL: PhotoVariant

class Photo(_message.Message):
    __slots__ = ("photo_id", "group_id", "uploader_account_id", "status", "content_type", "byte_size", "width", "height", "thumbnail_ready", "caption", "create_time", "folder_id")
    PHOTO_ID_FIELD_NUMBER: _ClassVar[int]
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    UPLOADER_ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    STATUS_FIELD_NUMBER: _ClassVar[int]
    CONTENT_TYPE_FIELD_NUMBER: _ClassVar[int]
    BYTE_SIZE_FIELD_NUMBER: _ClassVar[int]
    WIDTH_FIELD_NUMBER: _ClassVar[int]
    HEIGHT_FIELD_NUMBER: _ClassVar[int]
    THUMBNAIL_READY_FIELD_NUMBER: _ClassVar[int]
    CAPTION_FIELD_NUMBER: _ClassVar[int]
    CREATE_TIME_FIELD_NUMBER: _ClassVar[int]
    FOLDER_ID_FIELD_NUMBER: _ClassVar[int]
    photo_id: str
    group_id: str
    uploader_account_id: str
    status: PhotoStatus
    content_type: str
    byte_size: int
    width: int
    height: int
    thumbnail_ready: bool
    caption: str
    create_time: _timestamp_pb2.Timestamp
    folder_id: str
    def __init__(self, photo_id: _Optional[str] = ..., group_id: _Optional[str] = ..., uploader_account_id: _Optional[str] = ..., status: _Optional[_Union[PhotoStatus, str]] = ..., content_type: _Optional[str] = ..., byte_size: _Optional[int] = ..., width: _Optional[int] = ..., height: _Optional[int] = ..., thumbnail_ready: _Optional[bool] = ..., caption: _Optional[str] = ..., create_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., folder_id: _Optional[str] = ...) -> None: ...

class Folder(_message.Message):
    __slots__ = ("folder_id", "group_id", "name", "creator_account_id", "photo_count", "create_time")
    FOLDER_ID_FIELD_NUMBER: _ClassVar[int]
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    NAME_FIELD_NUMBER: _ClassVar[int]
    CREATOR_ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    PHOTO_COUNT_FIELD_NUMBER: _ClassVar[int]
    CREATE_TIME_FIELD_NUMBER: _ClassVar[int]
    folder_id: str
    group_id: str
    name: str
    creator_account_id: str
    photo_count: int
    create_time: _timestamp_pb2.Timestamp
    def __init__(self, folder_id: _Optional[str] = ..., group_id: _Optional[str] = ..., name: _Optional[str] = ..., creator_account_id: _Optional[str] = ..., photo_count: _Optional[int] = ..., create_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class CreateFolderRequest(_message.Message):
    __slots__ = ("group_id", "name")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    NAME_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    name: str
    def __init__(self, group_id: _Optional[str] = ..., name: _Optional[str] = ...) -> None: ...

class CreateFolderResponse(_message.Message):
    __slots__ = ("folder",)
    FOLDER_FIELD_NUMBER: _ClassVar[int]
    folder: Folder
    def __init__(self, folder: _Optional[_Union[Folder, _Mapping]] = ...) -> None: ...

class ListFoldersRequest(_message.Message):
    __slots__ = ("group_id",)
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    def __init__(self, group_id: _Optional[str] = ...) -> None: ...

class ListFoldersResponse(_message.Message):
    __slots__ = ("folders",)
    FOLDERS_FIELD_NUMBER: _ClassVar[int]
    folders: _containers.RepeatedCompositeFieldContainer[Folder]
    def __init__(self, folders: _Optional[_Iterable[_Union[Folder, _Mapping]]] = ...) -> None: ...

class RenameFolderRequest(_message.Message):
    __slots__ = ("group_id", "folder_id", "name")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    FOLDER_ID_FIELD_NUMBER: _ClassVar[int]
    NAME_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    folder_id: str
    name: str
    def __init__(self, group_id: _Optional[str] = ..., folder_id: _Optional[str] = ..., name: _Optional[str] = ...) -> None: ...

class RenameFolderResponse(_message.Message):
    __slots__ = ("folder",)
    FOLDER_FIELD_NUMBER: _ClassVar[int]
    folder: Folder
    def __init__(self, folder: _Optional[_Union[Folder, _Mapping]] = ...) -> None: ...

class DeleteFolderRequest(_message.Message):
    __slots__ = ("group_id", "folder_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    FOLDER_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    folder_id: str
    def __init__(self, group_id: _Optional[str] = ..., folder_id: _Optional[str] = ...) -> None: ...

class DeleteFolderResponse(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class MovePhotosRequest(_message.Message):
    __slots__ = ("group_id", "photo_ids", "folder_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    PHOTO_IDS_FIELD_NUMBER: _ClassVar[int]
    FOLDER_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    photo_ids: _containers.RepeatedScalarFieldContainer[str]
    folder_id: str
    def __init__(self, group_id: _Optional[str] = ..., photo_ids: _Optional[_Iterable[str]] = ..., folder_id: _Optional[str] = ...) -> None: ...

class MovePhotosResponse(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class SignedRequest(_message.Message):
    __slots__ = ("method", "url", "headers", "expire_time")
    class HeadersEntry(_message.Message):
        __slots__ = ("key", "value")
        KEY_FIELD_NUMBER: _ClassVar[int]
        VALUE_FIELD_NUMBER: _ClassVar[int]
        key: str
        value: str
        def __init__(self, key: _Optional[str] = ..., value: _Optional[str] = ...) -> None: ...
    METHOD_FIELD_NUMBER: _ClassVar[int]
    URL_FIELD_NUMBER: _ClassVar[int]
    HEADERS_FIELD_NUMBER: _ClassVar[int]
    EXPIRE_TIME_FIELD_NUMBER: _ClassVar[int]
    method: str
    url: str
    headers: _containers.ScalarMap[str, str]
    expire_time: _timestamp_pb2.Timestamp
    def __init__(self, method: _Optional[str] = ..., url: _Optional[str] = ..., headers: _Optional[_Mapping[str, str]] = ..., expire_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class CreateUploadRequest(_message.Message):
    __slots__ = ("group_id", "content_type", "byte_size", "sha256", "caption", "folder_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    CONTENT_TYPE_FIELD_NUMBER: _ClassVar[int]
    BYTE_SIZE_FIELD_NUMBER: _ClassVar[int]
    SHA256_FIELD_NUMBER: _ClassVar[int]
    CAPTION_FIELD_NUMBER: _ClassVar[int]
    FOLDER_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    content_type: str
    byte_size: int
    sha256: str
    caption: str
    folder_id: str
    def __init__(self, group_id: _Optional[str] = ..., content_type: _Optional[str] = ..., byte_size: _Optional[int] = ..., sha256: _Optional[str] = ..., caption: _Optional[str] = ..., folder_id: _Optional[str] = ...) -> None: ...

class CreateUploadResponse(_message.Message):
    __slots__ = ("upload_id", "upload")
    UPLOAD_ID_FIELD_NUMBER: _ClassVar[int]
    UPLOAD_FIELD_NUMBER: _ClassVar[int]
    upload_id: str
    upload: SignedRequest
    def __init__(self, upload_id: _Optional[str] = ..., upload: _Optional[_Union[SignedRequest, _Mapping]] = ...) -> None: ...

class CompleteUploadRequest(_message.Message):
    __slots__ = ("group_id", "upload_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    UPLOAD_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    upload_id: str
    def __init__(self, group_id: _Optional[str] = ..., upload_id: _Optional[str] = ...) -> None: ...

class CompleteUploadResponse(_message.Message):
    __slots__ = ("photo",)
    PHOTO_FIELD_NUMBER: _ClassVar[int]
    photo: Photo
    def __init__(self, photo: _Optional[_Union[Photo, _Mapping]] = ...) -> None: ...

class AbortUploadRequest(_message.Message):
    __slots__ = ("group_id", "upload_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    UPLOAD_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    upload_id: str
    def __init__(self, group_id: _Optional[str] = ..., upload_id: _Optional[str] = ...) -> None: ...

class AbortUploadResponse(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class ListPhotosRequest(_message.Message):
    __slots__ = ("group_id", "page_size", "page_token", "folder_id", "create_after", "create_before")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    PAGE_SIZE_FIELD_NUMBER: _ClassVar[int]
    PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    FOLDER_ID_FIELD_NUMBER: _ClassVar[int]
    CREATE_AFTER_FIELD_NUMBER: _ClassVar[int]
    CREATE_BEFORE_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    page_size: int
    page_token: str
    folder_id: str
    create_after: _timestamp_pb2.Timestamp
    create_before: _timestamp_pb2.Timestamp
    def __init__(self, group_id: _Optional[str] = ..., page_size: _Optional[int] = ..., page_token: _Optional[str] = ..., folder_id: _Optional[str] = ..., create_after: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., create_before: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class ListPhotosResponse(_message.Message):
    __slots__ = ("photos", "next_page_token")
    PHOTOS_FIELD_NUMBER: _ClassVar[int]
    NEXT_PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    photos: _containers.RepeatedCompositeFieldContainer[Photo]
    next_page_token: str
    def __init__(self, photos: _Optional[_Iterable[_Union[Photo, _Mapping]]] = ..., next_page_token: _Optional[str] = ...) -> None: ...

class GetPhotoRequest(_message.Message):
    __slots__ = ("group_id", "photo_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    PHOTO_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    photo_id: str
    def __init__(self, group_id: _Optional[str] = ..., photo_id: _Optional[str] = ...) -> None: ...

class GetPhotoResponse(_message.Message):
    __slots__ = ("photo",)
    PHOTO_FIELD_NUMBER: _ClassVar[int]
    photo: Photo
    def __init__(self, photo: _Optional[_Union[Photo, _Mapping]] = ...) -> None: ...

class CreateDownloadUrlRequest(_message.Message):
    __slots__ = ("group_id", "photo_id", "variant")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    PHOTO_ID_FIELD_NUMBER: _ClassVar[int]
    VARIANT_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    photo_id: str
    variant: PhotoVariant
    def __init__(self, group_id: _Optional[str] = ..., photo_id: _Optional[str] = ..., variant: _Optional[_Union[PhotoVariant, str]] = ...) -> None: ...

class CreateDownloadUrlResponse(_message.Message):
    __slots__ = ("download",)
    DOWNLOAD_FIELD_NUMBER: _ClassVar[int]
    download: SignedRequest
    def __init__(self, download: _Optional[_Union[SignedRequest, _Mapping]] = ...) -> None: ...

class DeletePhotoRequest(_message.Message):
    __slots__ = ("group_id", "photo_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    PHOTO_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    photo_id: str
    def __init__(self, group_id: _Optional[str] = ..., photo_id: _Optional[str] = ...) -> None: ...

class DeletePhotoResponse(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class ViewReportedPhotoRequest(_message.Message):
    __slots__ = ("report_id",)
    REPORT_ID_FIELD_NUMBER: _ClassVar[int]
    report_id: str
    def __init__(self, report_id: _Optional[str] = ...) -> None: ...

class ViewReportedPhotoResponse(_message.Message):
    __slots__ = ("photo", "download")
    PHOTO_FIELD_NUMBER: _ClassVar[int]
    DOWNLOAD_FIELD_NUMBER: _ClassVar[int]
    photo: Photo
    download: SignedRequest
    def __init__(self, photo: _Optional[_Union[Photo, _Mapping]] = ..., download: _Optional[_Union[SignedRequest, _Mapping]] = ...) -> None: ...

class DeleteReportedPhotoRequest(_message.Message):
    __slots__ = ("report_id", "reason")
    REPORT_ID_FIELD_NUMBER: _ClassVar[int]
    REASON_FIELD_NUMBER: _ClassVar[int]
    report_id: str
    reason: str
    def __init__(self, report_id: _Optional[str] = ..., reason: _Optional[str] = ...) -> None: ...

class DeleteReportedPhotoResponse(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class GetStorageUsageRequest(_message.Message):
    __slots__ = ("group_id",)
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    def __init__(self, group_id: _Optional[str] = ...) -> None: ...

class GetStorageUsageResponse(_message.Message):
    __slots__ = ("used_bytes", "reserved_bytes", "limit_bytes")
    USED_BYTES_FIELD_NUMBER: _ClassVar[int]
    RESERVED_BYTES_FIELD_NUMBER: _ClassVar[int]
    LIMIT_BYTES_FIELD_NUMBER: _ClassVar[int]
    used_bytes: int
    reserved_bytes: int
    limit_bytes: int
    def __init__(self, used_bytes: _Optional[int] = ..., reserved_bytes: _Optional[int] = ..., limit_bytes: _Optional[int] = ...) -> None: ...
