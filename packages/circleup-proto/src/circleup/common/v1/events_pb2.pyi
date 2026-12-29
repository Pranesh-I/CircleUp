import datetime

from circleup.common.v1 import audit_pb2 as _audit_pb2
from circleup.common.v1 import options_pb2 as _options_pb2
from google.protobuf import timestamp_pb2 as _timestamp_pb2
from google.protobuf.internal import containers as _containers
from google.protobuf.internal import enum_type_wrapper as _enum_type_wrapper
from google.protobuf import descriptor as _descriptor
from google.protobuf import message as _message
from collections.abc import Iterable as _Iterable, Mapping as _Mapping
from typing import ClassVar as _ClassVar, Optional as _Optional, Union as _Union

DESCRIPTOR: _descriptor.FileDescriptor

class ErasureOutcome(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    ERASURE_OUTCOME_UNSPECIFIED: _ClassVar[ErasureOutcome]
    ERASURE_OUTCOME_ERASED: _ClassVar[ErasureOutcome]
    ERASURE_OUTCOME_PSEUDONYMIZED: _ClassVar[ErasureOutcome]
ERASURE_OUTCOME_UNSPECIFIED: ErasureOutcome
ERASURE_OUTCOME_ERASED: ErasureOutcome
ERASURE_OUTCOME_PSEUDONYMIZED: ErasureOutcome

class DomainEvent(_message.Message):
    __slots__ = ("event_id", "occur_time", "producer", "correlation_id", "account_deleted", "account_data_erased", "audit_recorded", "rules_changed")
    EVENT_ID_FIELD_NUMBER: _ClassVar[int]
    OCCUR_TIME_FIELD_NUMBER: _ClassVar[int]
    PRODUCER_FIELD_NUMBER: _ClassVar[int]
    CORRELATION_ID_FIELD_NUMBER: _ClassVar[int]
    ACCOUNT_DELETED_FIELD_NUMBER: _ClassVar[int]
    ACCOUNT_DATA_ERASED_FIELD_NUMBER: _ClassVar[int]
    AUDIT_RECORDED_FIELD_NUMBER: _ClassVar[int]
    RULES_CHANGED_FIELD_NUMBER: _ClassVar[int]
    event_id: str
    occur_time: _timestamp_pb2.Timestamp
    producer: str
    correlation_id: str
    account_deleted: AccountDeleted
    account_data_erased: AccountDataErased
    audit_recorded: AuditRecorded
    rules_changed: RulesChanged
    def __init__(self, event_id: _Optional[str] = ..., occur_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., producer: _Optional[str] = ..., correlation_id: _Optional[str] = ..., account_deleted: _Optional[_Union[AccountDeleted, _Mapping]] = ..., account_data_erased: _Optional[_Union[AccountDataErased, _Mapping]] = ..., audit_recorded: _Optional[_Union[AuditRecorded, _Mapping]] = ..., rules_changed: _Optional[_Union[RulesChanged, _Mapping]] = ...) -> None: ...

class AccountDeleted(_message.Message):
    __slots__ = ("account_id", "delete_time", "erase_due_time")
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    DELETE_TIME_FIELD_NUMBER: _ClassVar[int]
    ERASE_DUE_TIME_FIELD_NUMBER: _ClassVar[int]
    account_id: str
    delete_time: _timestamp_pb2.Timestamp
    erase_due_time: _timestamp_pb2.Timestamp
    def __init__(self, account_id: _Optional[str] = ..., delete_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., erase_due_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class AccountDataErased(_message.Message):
    __slots__ = ("account_id", "deletion_event_id", "outcome", "erase_time")
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    DELETION_EVENT_ID_FIELD_NUMBER: _ClassVar[int]
    OUTCOME_FIELD_NUMBER: _ClassVar[int]
    ERASE_TIME_FIELD_NUMBER: _ClassVar[int]
    account_id: str
    deletion_event_id: str
    outcome: ErasureOutcome
    erase_time: _timestamp_pb2.Timestamp
    def __init__(self, account_id: _Optional[str] = ..., deletion_event_id: _Optional[str] = ..., outcome: _Optional[_Union[ErasureOutcome, str]] = ..., erase_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class AuditRecorded(_message.Message):
    __slots__ = ("operation", "actor_account_id", "target_id", "reason", "organization_ids", "report_id", "group_id")
    OPERATION_FIELD_NUMBER: _ClassVar[int]
    ACTOR_ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    TARGET_ID_FIELD_NUMBER: _ClassVar[int]
    REASON_FIELD_NUMBER: _ClassVar[int]
    ORGANIZATION_IDS_FIELD_NUMBER: _ClassVar[int]
    REPORT_ID_FIELD_NUMBER: _ClassVar[int]
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    operation: _audit_pb2.AuditOperation
    actor_account_id: str
    target_id: str
    reason: str
    organization_ids: _containers.RepeatedScalarFieldContainer[str]
    report_id: str
    group_id: str
    def __init__(self, operation: _Optional[_Union[_audit_pb2.AuditOperation, str]] = ..., actor_account_id: _Optional[str] = ..., target_id: _Optional[str] = ..., reason: _Optional[str] = ..., organization_ids: _Optional[_Iterable[str]] = ..., report_id: _Optional[str] = ..., group_id: _Optional[str] = ...) -> None: ...

class RulesChanged(_message.Message):
    __slots__ = ("rules_revision",)
    RULES_REVISION_FIELD_NUMBER: _ClassVar[int]
    rules_revision: int
    def __init__(self, rules_revision: _Optional[int] = ...) -> None: ...
