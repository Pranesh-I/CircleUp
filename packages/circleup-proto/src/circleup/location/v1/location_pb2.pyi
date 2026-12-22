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

class SharingDuration(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    SHARING_DURATION_UNSPECIFIED: _ClassVar[SharingDuration]
    SHARING_DURATION_FIFTEEN_MINUTES: _ClassVar[SharingDuration]
    SHARING_DURATION_ONE_HOUR: _ClassVar[SharingDuration]
    SHARING_DURATION_FOUR_HOURS: _ClassVar[SharingDuration]

class SharingStatus(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    SHARING_STATUS_UNSPECIFIED: _ClassVar[SharingStatus]
    SHARING_STATUS_ACTIVE: _ClassVar[SharingStatus]
    SHARING_STATUS_STOPPED: _ClassVar[SharingStatus]
    SHARING_STATUS_EXPIRED: _ClassVar[SharingStatus]
    SHARING_STATUS_REVOKED: _ClassVar[SharingStatus]
SHARING_DURATION_UNSPECIFIED: SharingDuration
SHARING_DURATION_FIFTEEN_MINUTES: SharingDuration
SHARING_DURATION_ONE_HOUR: SharingDuration
SHARING_DURATION_FOUR_HOURS: SharingDuration
SHARING_STATUS_UNSPECIFIED: SharingStatus
SHARING_STATUS_ACTIVE: SharingStatus
SHARING_STATUS_STOPPED: SharingStatus
SHARING_STATUS_EXPIRED: SharingStatus
SHARING_STATUS_REVOKED: SharingStatus

class Position(_message.Message):
    __slots__ = ("latitude", "longitude", "accuracy_meters", "capture_time")
    LATITUDE_FIELD_NUMBER: _ClassVar[int]
    LONGITUDE_FIELD_NUMBER: _ClassVar[int]
    ACCURACY_METERS_FIELD_NUMBER: _ClassVar[int]
    CAPTURE_TIME_FIELD_NUMBER: _ClassVar[int]
    latitude: float
    longitude: float
    accuracy_meters: float
    capture_time: _timestamp_pb2.Timestamp
    def __init__(self, latitude: _Optional[float] = ..., longitude: _Optional[float] = ..., accuracy_meters: _Optional[float] = ..., capture_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class SharingSession(_message.Message):
    __slots__ = ("session_id", "group_id", "account_id", "status", "start_time", "expire_time")
    SESSION_ID_FIELD_NUMBER: _ClassVar[int]
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    STATUS_FIELD_NUMBER: _ClassVar[int]
    START_TIME_FIELD_NUMBER: _ClassVar[int]
    EXPIRE_TIME_FIELD_NUMBER: _ClassVar[int]
    session_id: str
    group_id: str
    account_id: str
    status: SharingStatus
    start_time: _timestamp_pb2.Timestamp
    expire_time: _timestamp_pb2.Timestamp
    def __init__(self, session_id: _Optional[str] = ..., group_id: _Optional[str] = ..., account_id: _Optional[str] = ..., status: _Optional[_Union[SharingStatus, str]] = ..., start_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., expire_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class LiveLocation(_message.Message):
    __slots__ = ("account_id", "session_id", "position", "expire_time")
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    SESSION_ID_FIELD_NUMBER: _ClassVar[int]
    POSITION_FIELD_NUMBER: _ClassVar[int]
    EXPIRE_TIME_FIELD_NUMBER: _ClassVar[int]
    account_id: str
    session_id: str
    position: Position
    expire_time: _timestamp_pb2.Timestamp
    def __init__(self, account_id: _Optional[str] = ..., session_id: _Optional[str] = ..., position: _Optional[_Union[Position, _Mapping]] = ..., expire_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class Pin(_message.Message):
    __slots__ = ("pin_id", "group_id", "account_id", "position", "label", "expire_time")
    PIN_ID_FIELD_NUMBER: _ClassVar[int]
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    POSITION_FIELD_NUMBER: _ClassVar[int]
    LABEL_FIELD_NUMBER: _ClassVar[int]
    EXPIRE_TIME_FIELD_NUMBER: _ClassVar[int]
    pin_id: str
    group_id: str
    account_id: str
    position: Position
    label: str
    expire_time: _timestamp_pb2.Timestamp
    def __init__(self, pin_id: _Optional[str] = ..., group_id: _Optional[str] = ..., account_id: _Optional[str] = ..., position: _Optional[_Union[Position, _Mapping]] = ..., label: _Optional[str] = ..., expire_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class RevokeSharingRequest(_message.Message):
    __slots__ = ("group_id", "account_id", "reason")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    REASON_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    account_id: str
    reason: str
    def __init__(self, group_id: _Optional[str] = ..., account_id: _Optional[str] = ..., reason: _Optional[str] = ...) -> None: ...

class RevokeSharingResponse(_message.Message):
    __slots__ = ("revoked_count",)
    REVOKED_COUNT_FIELD_NUMBER: _ClassVar[int]
    revoked_count: int
    def __init__(self, revoked_count: _Optional[int] = ...) -> None: ...

class WatchLiveLocationsRequest(_message.Message):
    __slots__ = ("group_id",)
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    def __init__(self, group_id: _Optional[str] = ...) -> None: ...

class WatchLiveLocationsResponse(_message.Message):
    __slots__ = ("updated", "ended_session_id")
    UPDATED_FIELD_NUMBER: _ClassVar[int]
    ENDED_SESSION_ID_FIELD_NUMBER: _ClassVar[int]
    updated: LiveLocation
    ended_session_id: str
    def __init__(self, updated: _Optional[_Union[LiveLocation, _Mapping]] = ..., ended_session_id: _Optional[str] = ...) -> None: ...

class StartSharingRequest(_message.Message):
    __slots__ = ("group_id", "duration", "consent")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    DURATION_FIELD_NUMBER: _ClassVar[int]
    CONSENT_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    duration: SharingDuration
    consent: bool
    def __init__(self, group_id: _Optional[str] = ..., duration: _Optional[_Union[SharingDuration, str]] = ..., consent: _Optional[bool] = ...) -> None: ...

class StartSharingResponse(_message.Message):
    __slots__ = ("session",)
    SESSION_FIELD_NUMBER: _ClassVar[int]
    session: SharingSession
    def __init__(self, session: _Optional[_Union[SharingSession, _Mapping]] = ...) -> None: ...

class ListMySharingRequest(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class ListMySharingResponse(_message.Message):
    __slots__ = ("sessions",)
    SESSIONS_FIELD_NUMBER: _ClassVar[int]
    sessions: _containers.RepeatedCompositeFieldContainer[SharingSession]
    def __init__(self, sessions: _Optional[_Iterable[_Union[SharingSession, _Mapping]]] = ...) -> None: ...

class StopSharingRequest(_message.Message):
    __slots__ = ("group_id", "session_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    SESSION_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    session_id: str
    def __init__(self, group_id: _Optional[str] = ..., session_id: _Optional[str] = ...) -> None: ...

class StopSharingResponse(_message.Message):
    __slots__ = ("session",)
    SESSION_FIELD_NUMBER: _ClassVar[int]
    session: SharingSession
    def __init__(self, session: _Optional[_Union[SharingSession, _Mapping]] = ...) -> None: ...

class PublishPositionRequest(_message.Message):
    __slots__ = ("group_id", "session_id", "sequence", "position")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    SESSION_ID_FIELD_NUMBER: _ClassVar[int]
    SEQUENCE_FIELD_NUMBER: _ClassVar[int]
    POSITION_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    session_id: str
    sequence: int
    position: Position
    def __init__(self, group_id: _Optional[str] = ..., session_id: _Optional[str] = ..., sequence: _Optional[int] = ..., position: _Optional[_Union[Position, _Mapping]] = ...) -> None: ...

class PublishPositionResponse(_message.Message):
    __slots__ = ("accepted_sequence",)
    ACCEPTED_SEQUENCE_FIELD_NUMBER: _ClassVar[int]
    accepted_sequence: int
    def __init__(self, accepted_sequence: _Optional[int] = ...) -> None: ...

class GetLiveLocationsRequest(_message.Message):
    __slots__ = ("group_id",)
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    def __init__(self, group_id: _Optional[str] = ...) -> None: ...

class GetLiveLocationsResponse(_message.Message):
    __slots__ = ("locations",)
    LOCATIONS_FIELD_NUMBER: _ClassVar[int]
    locations: _containers.RepeatedCompositeFieldContainer[LiveLocation]
    def __init__(self, locations: _Optional[_Iterable[_Union[LiveLocation, _Mapping]]] = ...) -> None: ...

class CreatePinRequest(_message.Message):
    __slots__ = ("group_id", "position", "label")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    POSITION_FIELD_NUMBER: _ClassVar[int]
    LABEL_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    position: Position
    label: str
    def __init__(self, group_id: _Optional[str] = ..., position: _Optional[_Union[Position, _Mapping]] = ..., label: _Optional[str] = ...) -> None: ...

class CreatePinResponse(_message.Message):
    __slots__ = ("pin",)
    PIN_FIELD_NUMBER: _ClassVar[int]
    pin: Pin
    def __init__(self, pin: _Optional[_Union[Pin, _Mapping]] = ...) -> None: ...

class ListPinsRequest(_message.Message):
    __slots__ = ("group_id",)
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    def __init__(self, group_id: _Optional[str] = ...) -> None: ...

class ListPinsResponse(_message.Message):
    __slots__ = ("pins",)
    PINS_FIELD_NUMBER: _ClassVar[int]
    pins: _containers.RepeatedCompositeFieldContainer[Pin]
    def __init__(self, pins: _Optional[_Iterable[_Union[Pin, _Mapping]]] = ...) -> None: ...

class DeletePinRequest(_message.Message):
    __slots__ = ("group_id", "pin_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    PIN_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    pin_id: str
    def __init__(self, group_id: _Optional[str] = ..., pin_id: _Optional[str] = ...) -> None: ...

class DeletePinResponse(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...
