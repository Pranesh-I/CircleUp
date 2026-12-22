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

class CallKind(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    CALL_KIND_UNSPECIFIED: _ClassVar[CallKind]
    CALL_KIND_AUDIO: _ClassVar[CallKind]
    CALL_KIND_VIDEO: _ClassVar[CallKind]

class CallStatus(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    CALL_STATUS_UNSPECIFIED: _ClassVar[CallStatus]
    CALL_STATUS_RINGING: _ClassVar[CallStatus]
    CALL_STATUS_ACTIVE: _ClassVar[CallStatus]
    CALL_STATUS_ENDED: _ClassVar[CallStatus]

class ParticipantStatus(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    PARTICIPANT_STATUS_UNSPECIFIED: _ClassVar[ParticipantStatus]
    PARTICIPANT_STATUS_RINGING: _ClassVar[ParticipantStatus]
    PARTICIPANT_STATUS_JOINED: _ClassVar[ParticipantStatus]
    PARTICIPANT_STATUS_DECLINED: _ClassVar[ParticipantStatus]
    PARTICIPANT_STATUS_LEFT: _ClassVar[ParticipantStatus]
    PARTICIPANT_STATUS_REMOVED: _ClassVar[ParticipantStatus]
CALL_KIND_UNSPECIFIED: CallKind
CALL_KIND_AUDIO: CallKind
CALL_KIND_VIDEO: CallKind
CALL_STATUS_UNSPECIFIED: CallStatus
CALL_STATUS_RINGING: CallStatus
CALL_STATUS_ACTIVE: CallStatus
CALL_STATUS_ENDED: CallStatus
PARTICIPANT_STATUS_UNSPECIFIED: ParticipantStatus
PARTICIPANT_STATUS_RINGING: ParticipantStatus
PARTICIPANT_STATUS_JOINED: ParticipantStatus
PARTICIPANT_STATUS_DECLINED: ParticipantStatus
PARTICIPANT_STATUS_LEFT: ParticipantStatus
PARTICIPANT_STATUS_REMOVED: ParticipantStatus

class Participant(_message.Message):
    __slots__ = ("account_id", "status", "audio_muted", "video_muted", "join_time")
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    STATUS_FIELD_NUMBER: _ClassVar[int]
    AUDIO_MUTED_FIELD_NUMBER: _ClassVar[int]
    VIDEO_MUTED_FIELD_NUMBER: _ClassVar[int]
    JOIN_TIME_FIELD_NUMBER: _ClassVar[int]
    account_id: str
    status: ParticipantStatus
    audio_muted: bool
    video_muted: bool
    join_time: _timestamp_pb2.Timestamp
    def __init__(self, account_id: _Optional[str] = ..., status: _Optional[_Union[ParticipantStatus, str]] = ..., audio_muted: _Optional[bool] = ..., video_muted: _Optional[bool] = ..., join_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class Call(_message.Message):
    __slots__ = ("call_id", "group_id", "initiator_account_id", "kind", "status", "participants", "maximum_participants", "start_time", "end_deadline", "end_time", "event_id")
    CALL_ID_FIELD_NUMBER: _ClassVar[int]
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    INITIATOR_ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    KIND_FIELD_NUMBER: _ClassVar[int]
    STATUS_FIELD_NUMBER: _ClassVar[int]
    PARTICIPANTS_FIELD_NUMBER: _ClassVar[int]
    MAXIMUM_PARTICIPANTS_FIELD_NUMBER: _ClassVar[int]
    START_TIME_FIELD_NUMBER: _ClassVar[int]
    END_DEADLINE_FIELD_NUMBER: _ClassVar[int]
    END_TIME_FIELD_NUMBER: _ClassVar[int]
    EVENT_ID_FIELD_NUMBER: _ClassVar[int]
    call_id: str
    group_id: str
    initiator_account_id: str
    kind: CallKind
    status: CallStatus
    participants: _containers.RepeatedCompositeFieldContainer[Participant]
    maximum_participants: int
    start_time: _timestamp_pb2.Timestamp
    end_deadline: _timestamp_pb2.Timestamp
    end_time: _timestamp_pb2.Timestamp
    event_id: str
    def __init__(self, call_id: _Optional[str] = ..., group_id: _Optional[str] = ..., initiator_account_id: _Optional[str] = ..., kind: _Optional[_Union[CallKind, str]] = ..., status: _Optional[_Union[CallStatus, str]] = ..., participants: _Optional[_Iterable[_Union[Participant, _Mapping]]] = ..., maximum_participants: _Optional[int] = ..., start_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., end_deadline: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., end_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., event_id: _Optional[str] = ...) -> None: ...

class StartEventCallRequest(_message.Message):
    __slots__ = ("group_id", "event_id", "account_id", "kind", "trigger_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    EVENT_ID_FIELD_NUMBER: _ClassVar[int]
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    KIND_FIELD_NUMBER: _ClassVar[int]
    TRIGGER_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    event_id: str
    account_id: str
    kind: CallKind
    trigger_id: str
    def __init__(self, group_id: _Optional[str] = ..., event_id: _Optional[str] = ..., account_id: _Optional[str] = ..., kind: _Optional[_Union[CallKind, str]] = ..., trigger_id: _Optional[str] = ...) -> None: ...

class StartEventCallResponse(_message.Message):
    __slots__ = ("call",)
    CALL_FIELD_NUMBER: _ClassVar[int]
    call: Call
    def __init__(self, call: _Optional[_Union[Call, _Mapping]] = ...) -> None: ...

class RevokeParticipantsRequest(_message.Message):
    __slots__ = ("group_id", "account_id", "reason")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    REASON_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    account_id: str
    reason: str
    def __init__(self, group_id: _Optional[str] = ..., account_id: _Optional[str] = ..., reason: _Optional[str] = ...) -> None: ...

class RevokeParticipantsResponse(_message.Message):
    __slots__ = ("revoked_count",)
    REVOKED_COUNT_FIELD_NUMBER: _ClassVar[int]
    revoked_count: int
    def __init__(self, revoked_count: _Optional[int] = ...) -> None: ...

class HandleProviderEventRequest(_message.Message):
    __slots__ = ("body", "authorization")
    BODY_FIELD_NUMBER: _ClassVar[int]
    AUTHORIZATION_FIELD_NUMBER: _ClassVar[int]
    body: bytes
    authorization: str
    def __init__(self, body: _Optional[bytes] = ..., authorization: _Optional[str] = ...) -> None: ...

class HandleProviderEventResponse(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class StartCallRequest(_message.Message):
    __slots__ = ("group_id", "kind")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    KIND_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    kind: CallKind
    def __init__(self, group_id: _Optional[str] = ..., kind: _Optional[_Union[CallKind, str]] = ...) -> None: ...

class StartCallResponse(_message.Message):
    __slots__ = ("call",)
    CALL_FIELD_NUMBER: _ClassVar[int]
    call: Call
    def __init__(self, call: _Optional[_Union[Call, _Mapping]] = ...) -> None: ...

class ListCallsRequest(_message.Message):
    __slots__ = ("group_id", "status", "page_size", "page_token")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    STATUS_FIELD_NUMBER: _ClassVar[int]
    PAGE_SIZE_FIELD_NUMBER: _ClassVar[int]
    PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    status: CallStatus
    page_size: int
    page_token: str
    def __init__(self, group_id: _Optional[str] = ..., status: _Optional[_Union[CallStatus, str]] = ..., page_size: _Optional[int] = ..., page_token: _Optional[str] = ...) -> None: ...

class ListCallsResponse(_message.Message):
    __slots__ = ("calls", "next_page_token")
    CALLS_FIELD_NUMBER: _ClassVar[int]
    NEXT_PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    calls: _containers.RepeatedCompositeFieldContainer[Call]
    next_page_token: str
    def __init__(self, calls: _Optional[_Iterable[_Union[Call, _Mapping]]] = ..., next_page_token: _Optional[str] = ...) -> None: ...

class GetCallRequest(_message.Message):
    __slots__ = ("group_id", "call_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    CALL_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    call_id: str
    def __init__(self, group_id: _Optional[str] = ..., call_id: _Optional[str] = ...) -> None: ...

class GetCallResponse(_message.Message):
    __slots__ = ("call",)
    CALL_FIELD_NUMBER: _ClassVar[int]
    call: Call
    def __init__(self, call: _Optional[_Union[Call, _Mapping]] = ...) -> None: ...

class JoinCallRequest(_message.Message):
    __slots__ = ("group_id", "call_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    CALL_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    call_id: str
    def __init__(self, group_id: _Optional[str] = ..., call_id: _Optional[str] = ...) -> None: ...

class JoinCallResponse(_message.Message):
    __slots__ = ("call", "server_url", "access_token", "token_expire_time", "join_with_media_off")
    CALL_FIELD_NUMBER: _ClassVar[int]
    SERVER_URL_FIELD_NUMBER: _ClassVar[int]
    ACCESS_TOKEN_FIELD_NUMBER: _ClassVar[int]
    TOKEN_EXPIRE_TIME_FIELD_NUMBER: _ClassVar[int]
    JOIN_WITH_MEDIA_OFF_FIELD_NUMBER: _ClassVar[int]
    call: Call
    server_url: str
    access_token: str
    token_expire_time: _timestamp_pb2.Timestamp
    join_with_media_off: bool
    def __init__(self, call: _Optional[_Union[Call, _Mapping]] = ..., server_url: _Optional[str] = ..., access_token: _Optional[str] = ..., token_expire_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., join_with_media_off: _Optional[bool] = ...) -> None: ...

class DeclineCallRequest(_message.Message):
    __slots__ = ("group_id", "call_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    CALL_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    call_id: str
    def __init__(self, group_id: _Optional[str] = ..., call_id: _Optional[str] = ...) -> None: ...

class DeclineCallResponse(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class LeaveCallRequest(_message.Message):
    __slots__ = ("group_id", "call_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    CALL_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    call_id: str
    def __init__(self, group_id: _Optional[str] = ..., call_id: _Optional[str] = ...) -> None: ...

class LeaveCallResponse(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class EndCallRequest(_message.Message):
    __slots__ = ("group_id", "call_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    CALL_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    call_id: str
    def __init__(self, group_id: _Optional[str] = ..., call_id: _Optional[str] = ...) -> None: ...

class EndCallResponse(_message.Message):
    __slots__ = ("call",)
    CALL_FIELD_NUMBER: _ClassVar[int]
    call: Call
    def __init__(self, call: _Optional[_Union[Call, _Mapping]] = ...) -> None: ...

class SetMediaStateRequest(_message.Message):
    __slots__ = ("group_id", "call_id", "audio_muted", "video_muted")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    CALL_ID_FIELD_NUMBER: _ClassVar[int]
    AUDIO_MUTED_FIELD_NUMBER: _ClassVar[int]
    VIDEO_MUTED_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    call_id: str
    audio_muted: bool
    video_muted: bool
    def __init__(self, group_id: _Optional[str] = ..., call_id: _Optional[str] = ..., audio_muted: _Optional[bool] = ..., video_muted: _Optional[bool] = ...) -> None: ...

class SetMediaStateResponse(_message.Message):
    __slots__ = ("participant",)
    PARTICIPANT_FIELD_NUMBER: _ClassVar[int]
    participant: Participant
    def __init__(self, participant: _Optional[_Union[Participant, _Mapping]] = ...) -> None: ...
