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

class NotificationKind(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    NOTIFICATION_KIND_UNSPECIFIED: _ClassVar[NotificationKind]
    NOTIFICATION_KIND_GROUP_INVITATION: _ClassVar[NotificationKind]
    NOTIFICATION_KIND_ORGANIZATION_INVITATION: _ClassVar[NotificationKind]
    NOTIFICATION_KIND_CONTACT_VERIFICATION: _ClassVar[NotificationKind]
    NOTIFICATION_KIND_MEMBERSHIP_CHANGED: _ClassVar[NotificationKind]
    NOTIFICATION_KIND_INCOMING_CALL: _ClassVar[NotificationKind]
    NOTIFICATION_KIND_CALL_ENDED: _ClassVar[NotificationKind]
    NOTIFICATION_KIND_EVENT_CREATED: _ClassVar[NotificationKind]
    NOTIFICATION_KIND_EVENT_CHANGED: _ClassVar[NotificationKind]
    NOTIFICATION_KIND_EVENT_REMINDER: _ClassVar[NotificationKind]
    NOTIFICATION_KIND_EVENT_STARTED: _ClassVar[NotificationKind]
    NOTIFICATION_KIND_EXPENSE_CHANGED: _ClassVar[NotificationKind]
    NOTIFICATION_KIND_SETTLEMENT_CHANGED: _ClassVar[NotificationKind]
    NOTIFICATION_KIND_ACCOUNT_NOTICE: _ClassVar[NotificationKind]
    NOTIFICATION_KIND_CHAT_MESSAGE: _ClassVar[NotificationKind]

class DevicePlatform(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    DEVICE_PLATFORM_UNSPECIFIED: _ClassVar[DevicePlatform]
    DEVICE_PLATFORM_ANDROID: _ClassVar[DevicePlatform]
    DEVICE_PLATFORM_IOS: _ClassVar[DevicePlatform]
    DEVICE_PLATFORM_WEB: _ClassVar[DevicePlatform]
NOTIFICATION_KIND_UNSPECIFIED: NotificationKind
NOTIFICATION_KIND_GROUP_INVITATION: NotificationKind
NOTIFICATION_KIND_ORGANIZATION_INVITATION: NotificationKind
NOTIFICATION_KIND_CONTACT_VERIFICATION: NotificationKind
NOTIFICATION_KIND_MEMBERSHIP_CHANGED: NotificationKind
NOTIFICATION_KIND_INCOMING_CALL: NotificationKind
NOTIFICATION_KIND_CALL_ENDED: NotificationKind
NOTIFICATION_KIND_EVENT_CREATED: NotificationKind
NOTIFICATION_KIND_EVENT_CHANGED: NotificationKind
NOTIFICATION_KIND_EVENT_REMINDER: NotificationKind
NOTIFICATION_KIND_EVENT_STARTED: NotificationKind
NOTIFICATION_KIND_EXPENSE_CHANGED: NotificationKind
NOTIFICATION_KIND_SETTLEMENT_CHANGED: NotificationKind
NOTIFICATION_KIND_ACCOUNT_NOTICE: NotificationKind
NOTIFICATION_KIND_CHAT_MESSAGE: NotificationKind
DEVICE_PLATFORM_UNSPECIFIED: DevicePlatform
DEVICE_PLATFORM_ANDROID: DevicePlatform
DEVICE_PLATFORM_IOS: DevicePlatform
DEVICE_PLATFORM_WEB: DevicePlatform

class Notification(_message.Message):
    __slots__ = ("notification_id", "kind", "title", "body", "data", "read", "create_time")
    class DataEntry(_message.Message):
        __slots__ = ("key", "value")
        KEY_FIELD_NUMBER: _ClassVar[int]
        VALUE_FIELD_NUMBER: _ClassVar[int]
        key: str
        value: str
        def __init__(self, key: _Optional[str] = ..., value: _Optional[str] = ...) -> None: ...
    NOTIFICATION_ID_FIELD_NUMBER: _ClassVar[int]
    KIND_FIELD_NUMBER: _ClassVar[int]
    TITLE_FIELD_NUMBER: _ClassVar[int]
    BODY_FIELD_NUMBER: _ClassVar[int]
    DATA_FIELD_NUMBER: _ClassVar[int]
    READ_FIELD_NUMBER: _ClassVar[int]
    CREATE_TIME_FIELD_NUMBER: _ClassVar[int]
    notification_id: str
    kind: NotificationKind
    title: str
    body: str
    data: _containers.ScalarMap[str, str]
    read: bool
    create_time: _timestamp_pb2.Timestamp
    def __init__(self, notification_id: _Optional[str] = ..., kind: _Optional[_Union[NotificationKind, str]] = ..., title: _Optional[str] = ..., body: _Optional[str] = ..., data: _Optional[_Mapping[str, str]] = ..., read: _Optional[bool] = ..., create_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class Preferences(_message.Message):
    __slots__ = ("push_enabled", "email_enabled", "sms_enabled", "muted_kinds", "hide_previews", "muted_group_ids")
    PUSH_ENABLED_FIELD_NUMBER: _ClassVar[int]
    EMAIL_ENABLED_FIELD_NUMBER: _ClassVar[int]
    SMS_ENABLED_FIELD_NUMBER: _ClassVar[int]
    MUTED_KINDS_FIELD_NUMBER: _ClassVar[int]
    HIDE_PREVIEWS_FIELD_NUMBER: _ClassVar[int]
    MUTED_GROUP_IDS_FIELD_NUMBER: _ClassVar[int]
    push_enabled: bool
    email_enabled: bool
    sms_enabled: bool
    muted_kinds: _containers.RepeatedScalarFieldContainer[NotificationKind]
    hide_previews: bool
    muted_group_ids: _containers.RepeatedScalarFieldContainer[str]
    def __init__(self, push_enabled: _Optional[bool] = ..., email_enabled: _Optional[bool] = ..., sms_enabled: _Optional[bool] = ..., muted_kinds: _Optional[_Iterable[_Union[NotificationKind, str]]] = ..., hide_previews: _Optional[bool] = ..., muted_group_ids: _Optional[_Iterable[str]] = ...) -> None: ...

class SendNotificationRequest(_message.Message):
    __slots__ = ("deduplication_id", "account_ids", "kind", "data", "expire_time", "group_id")
    class DataEntry(_message.Message):
        __slots__ = ("key", "value")
        KEY_FIELD_NUMBER: _ClassVar[int]
        VALUE_FIELD_NUMBER: _ClassVar[int]
        key: str
        value: str
        def __init__(self, key: _Optional[str] = ..., value: _Optional[str] = ...) -> None: ...
    DEDUPLICATION_ID_FIELD_NUMBER: _ClassVar[int]
    ACCOUNT_IDS_FIELD_NUMBER: _ClassVar[int]
    KIND_FIELD_NUMBER: _ClassVar[int]
    DATA_FIELD_NUMBER: _ClassVar[int]
    EXPIRE_TIME_FIELD_NUMBER: _ClassVar[int]
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    deduplication_id: str
    account_ids: _containers.RepeatedScalarFieldContainer[str]
    kind: NotificationKind
    data: _containers.ScalarMap[str, str]
    expire_time: _timestamp_pb2.Timestamp
    group_id: str
    def __init__(self, deduplication_id: _Optional[str] = ..., account_ids: _Optional[_Iterable[str]] = ..., kind: _Optional[_Union[NotificationKind, str]] = ..., data: _Optional[_Mapping[str, str]] = ..., expire_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., group_id: _Optional[str] = ...) -> None: ...

class SendNotificationResponse(_message.Message):
    __slots__ = ("accepted_count",)
    ACCEPTED_COUNT_FIELD_NUMBER: _ClassVar[int]
    accepted_count: int
    def __init__(self, accepted_count: _Optional[int] = ...) -> None: ...

class SendDirectMessageRequest(_message.Message):
    __slots__ = ("deduplication_id", "kind", "email", "phone", "data", "expire_time")
    class DataEntry(_message.Message):
        __slots__ = ("key", "value")
        KEY_FIELD_NUMBER: _ClassVar[int]
        VALUE_FIELD_NUMBER: _ClassVar[int]
        key: str
        value: str
        def __init__(self, key: _Optional[str] = ..., value: _Optional[str] = ...) -> None: ...
    DEDUPLICATION_ID_FIELD_NUMBER: _ClassVar[int]
    KIND_FIELD_NUMBER: _ClassVar[int]
    EMAIL_FIELD_NUMBER: _ClassVar[int]
    PHONE_FIELD_NUMBER: _ClassVar[int]
    DATA_FIELD_NUMBER: _ClassVar[int]
    EXPIRE_TIME_FIELD_NUMBER: _ClassVar[int]
    deduplication_id: str
    kind: NotificationKind
    email: str
    phone: str
    data: _containers.ScalarMap[str, str]
    expire_time: _timestamp_pb2.Timestamp
    def __init__(self, deduplication_id: _Optional[str] = ..., kind: _Optional[_Union[NotificationKind, str]] = ..., email: _Optional[str] = ..., phone: _Optional[str] = ..., data: _Optional[_Mapping[str, str]] = ..., expire_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class SendDirectMessageResponse(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class WatchNotificationsRequest(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class WatchNotificationsResponse(_message.Message):
    __slots__ = ("notification",)
    NOTIFICATION_FIELD_NUMBER: _ClassVar[int]
    notification: Notification
    def __init__(self, notification: _Optional[_Union[Notification, _Mapping]] = ...) -> None: ...

class ListNotificationsRequest(_message.Message):
    __slots__ = ("unread_only", "page_size", "page_token")
    UNREAD_ONLY_FIELD_NUMBER: _ClassVar[int]
    PAGE_SIZE_FIELD_NUMBER: _ClassVar[int]
    PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    unread_only: bool
    page_size: int
    page_token: str
    def __init__(self, unread_only: _Optional[bool] = ..., page_size: _Optional[int] = ..., page_token: _Optional[str] = ...) -> None: ...

class ListNotificationsResponse(_message.Message):
    __slots__ = ("notifications", "unread_count", "next_page_token")
    NOTIFICATIONS_FIELD_NUMBER: _ClassVar[int]
    UNREAD_COUNT_FIELD_NUMBER: _ClassVar[int]
    NEXT_PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    notifications: _containers.RepeatedCompositeFieldContainer[Notification]
    unread_count: int
    next_page_token: str
    def __init__(self, notifications: _Optional[_Iterable[_Union[Notification, _Mapping]]] = ..., unread_count: _Optional[int] = ..., next_page_token: _Optional[str] = ...) -> None: ...

class MarkNotificationReadRequest(_message.Message):
    __slots__ = ("notification_id",)
    NOTIFICATION_ID_FIELD_NUMBER: _ClassVar[int]
    notification_id: str
    def __init__(self, notification_id: _Optional[str] = ...) -> None: ...

class MarkNotificationReadResponse(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class MarkAllNotificationsReadRequest(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class MarkAllNotificationsReadResponse(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class GetPreferencesRequest(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class GetPreferencesResponse(_message.Message):
    __slots__ = ("preferences",)
    PREFERENCES_FIELD_NUMBER: _ClassVar[int]
    preferences: Preferences
    def __init__(self, preferences: _Optional[_Union[Preferences, _Mapping]] = ...) -> None: ...

class UpdatePreferencesRequest(_message.Message):
    __slots__ = ("preferences",)
    PREFERENCES_FIELD_NUMBER: _ClassVar[int]
    preferences: Preferences
    def __init__(self, preferences: _Optional[_Union[Preferences, _Mapping]] = ...) -> None: ...

class UpdatePreferencesResponse(_message.Message):
    __slots__ = ("preferences",)
    PREFERENCES_FIELD_NUMBER: _ClassVar[int]
    preferences: Preferences
    def __init__(self, preferences: _Optional[_Union[Preferences, _Mapping]] = ...) -> None: ...

class SetGroupMuteRequest(_message.Message):
    __slots__ = ("group_id", "muted")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    MUTED_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    muted: bool
    def __init__(self, group_id: _Optional[str] = ..., muted: _Optional[bool] = ...) -> None: ...

class SetGroupMuteResponse(_message.Message):
    __slots__ = ("preferences",)
    PREFERENCES_FIELD_NUMBER: _ClassVar[int]
    preferences: Preferences
    def __init__(self, preferences: _Optional[_Union[Preferences, _Mapping]] = ...) -> None: ...

class RegisterDeviceRequest(_message.Message):
    __slots__ = ("platform", "push_token")
    PLATFORM_FIELD_NUMBER: _ClassVar[int]
    PUSH_TOKEN_FIELD_NUMBER: _ClassVar[int]
    platform: DevicePlatform
    push_token: str
    def __init__(self, platform: _Optional[_Union[DevicePlatform, str]] = ..., push_token: _Optional[str] = ...) -> None: ...

class RegisterDeviceResponse(_message.Message):
    __slots__ = ("device_id",)
    DEVICE_ID_FIELD_NUMBER: _ClassVar[int]
    device_id: str
    def __init__(self, device_id: _Optional[str] = ...) -> None: ...

class UnregisterDeviceRequest(_message.Message):
    __slots__ = ("device_id",)
    DEVICE_ID_FIELD_NUMBER: _ClassVar[int]
    device_id: str
    def __init__(self, device_id: _Optional[str] = ...) -> None: ...

class UnregisterDeviceResponse(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...
