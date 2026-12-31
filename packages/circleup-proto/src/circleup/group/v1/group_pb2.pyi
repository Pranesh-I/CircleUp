import datetime

from circleup.common.v1 import actions_pb2 as _actions_pb2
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

class GroupStatus(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    GROUP_STATUS_UNSPECIFIED: _ClassVar[GroupStatus]
    GROUP_STATUS_PENDING: _ClassVar[GroupStatus]
    GROUP_STATUS_ACTIVE: _ClassVar[GroupStatus]
    GROUP_STATUS_RESTRICTED: _ClassVar[GroupStatus]
    GROUP_STATUS_SUSPENDED: _ClassVar[GroupStatus]
    GROUP_STATUS_CLOSED: _ClassVar[GroupStatus]

class GroupColour(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    GROUP_COLOUR_UNSPECIFIED: _ClassVar[GroupColour]
    GROUP_COLOUR_BLUE: _ClassVar[GroupColour]
    GROUP_COLOUR_ORANGE: _ClassVar[GroupColour]
    GROUP_COLOUR_YELLOW: _ClassVar[GroupColour]
    GROUP_COLOUR_GREEN: _ClassVar[GroupColour]
    GROUP_COLOUR_TEAL: _ClassVar[GroupColour]
    GROUP_COLOUR_PINK: _ClassVar[GroupColour]
    GROUP_COLOUR_VIOLET: _ClassVar[GroupColour]
    GROUP_COLOUR_RED: _ClassVar[GroupColour]
    GROUP_COLOUR_LIME: _ClassVar[GroupColour]

class MemberRole(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    MEMBER_ROLE_UNSPECIFIED: _ClassVar[MemberRole]
    MEMBER_ROLE_MEMBER: _ClassVar[MemberRole]
    MEMBER_ROLE_OWNER: _ClassVar[MemberRole]

class InvitationChannel(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    INVITATION_CHANNEL_UNSPECIFIED: _ClassVar[InvitationChannel]
    INVITATION_CHANNEL_LINK: _ClassVar[InvitationChannel]
    INVITATION_CHANNEL_EMAIL: _ClassVar[InvitationChannel]
    INVITATION_CHANNEL_PHONE: _ClassVar[InvitationChannel]

class InvitationStatus(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    INVITATION_STATUS_UNSPECIFIED: _ClassVar[InvitationStatus]
    INVITATION_STATUS_PENDING: _ClassVar[InvitationStatus]
    INVITATION_STATUS_ACCEPTED: _ClassVar[InvitationStatus]
    INVITATION_STATUS_DECLINED: _ClassVar[InvitationStatus]
    INVITATION_STATUS_REVOKED: _ClassVar[InvitationStatus]
    INVITATION_STATUS_EXPIRED: _ClassVar[InvitationStatus]

class RuleScope(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    RULE_SCOPE_UNSPECIFIED: _ClassVar[RuleScope]
    RULE_SCOPE_GLOBAL: _ClassVar[RuleScope]
    RULE_SCOPE_REGION: _ClassVar[RuleScope]
    RULE_SCOPE_ORGANIZATION: _ClassVar[RuleScope]

class ReportStatus(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    REPORT_STATUS_UNSPECIFIED: _ClassVar[ReportStatus]
    REPORT_STATUS_OPEN: _ClassVar[ReportStatus]
    REPORT_STATUS_RESOLVED: _ClassVar[ReportStatus]
    REPORT_STATUS_DISMISSED: _ClassVar[ReportStatus]
    REPORT_STATUS_REVIEWING: _ClassVar[ReportStatus]

class ReportCategory(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    REPORT_CATEGORY_UNSPECIFIED: _ClassVar[ReportCategory]
    REPORT_CATEGORY_HARASSMENT: _ClassVar[ReportCategory]
    REPORT_CATEGORY_INAPPROPRIATE_CONTENT: _ClassVar[ReportCategory]
    REPORT_CATEGORY_SPAM: _ClassVar[ReportCategory]
    REPORT_CATEGORY_SAFETY: _ClassVar[ReportCategory]
    REPORT_CATEGORY_OTHER: _ClassVar[ReportCategory]

class ReportSubject(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    REPORT_SUBJECT_UNSPECIFIED: _ClassVar[ReportSubject]
    REPORT_SUBJECT_ACCOUNT: _ClassVar[ReportSubject]
    REPORT_SUBJECT_GROUP: _ClassVar[ReportSubject]
    REPORT_SUBJECT_PHOTO: _ClassVar[ReportSubject]
    REPORT_SUBJECT_EVENT: _ClassVar[ReportSubject]

class ImageType(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    IMAGE_TYPE_UNSPECIFIED: _ClassVar[ImageType]
    IMAGE_TYPE_JPEG: _ClassVar[ImageType]
    IMAGE_TYPE_PNG: _ClassVar[ImageType]
    IMAGE_TYPE_WEBP: _ClassVar[ImageType]

class ChatReactionKind(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    CHAT_REACTION_KIND_UNSPECIFIED: _ClassVar[ChatReactionKind]
    CHAT_REACTION_KIND_THUMBS_UP: _ClassVar[ChatReactionKind]
    CHAT_REACTION_KIND_HEART: _ClassVar[ChatReactionKind]
    CHAT_REACTION_KIND_LAUGH: _ClassVar[ChatReactionKind]
    CHAT_REACTION_KIND_SURPRISED: _ClassVar[ChatReactionKind]
    CHAT_REACTION_KIND_SAD: _ClassVar[ChatReactionKind]
    CHAT_REACTION_KIND_THANKS: _ClassVar[ChatReactionKind]
GROUP_STATUS_UNSPECIFIED: GroupStatus
GROUP_STATUS_PENDING: GroupStatus
GROUP_STATUS_ACTIVE: GroupStatus
GROUP_STATUS_RESTRICTED: GroupStatus
GROUP_STATUS_SUSPENDED: GroupStatus
GROUP_STATUS_CLOSED: GroupStatus
GROUP_COLOUR_UNSPECIFIED: GroupColour
GROUP_COLOUR_BLUE: GroupColour
GROUP_COLOUR_ORANGE: GroupColour
GROUP_COLOUR_YELLOW: GroupColour
GROUP_COLOUR_GREEN: GroupColour
GROUP_COLOUR_TEAL: GroupColour
GROUP_COLOUR_PINK: GroupColour
GROUP_COLOUR_VIOLET: GroupColour
GROUP_COLOUR_RED: GroupColour
GROUP_COLOUR_LIME: GroupColour
MEMBER_ROLE_UNSPECIFIED: MemberRole
MEMBER_ROLE_MEMBER: MemberRole
MEMBER_ROLE_OWNER: MemberRole
INVITATION_CHANNEL_UNSPECIFIED: InvitationChannel
INVITATION_CHANNEL_LINK: InvitationChannel
INVITATION_CHANNEL_EMAIL: InvitationChannel
INVITATION_CHANNEL_PHONE: InvitationChannel
INVITATION_STATUS_UNSPECIFIED: InvitationStatus
INVITATION_STATUS_PENDING: InvitationStatus
INVITATION_STATUS_ACCEPTED: InvitationStatus
INVITATION_STATUS_DECLINED: InvitationStatus
INVITATION_STATUS_REVOKED: InvitationStatus
INVITATION_STATUS_EXPIRED: InvitationStatus
RULE_SCOPE_UNSPECIFIED: RuleScope
RULE_SCOPE_GLOBAL: RuleScope
RULE_SCOPE_REGION: RuleScope
RULE_SCOPE_ORGANIZATION: RuleScope
REPORT_STATUS_UNSPECIFIED: ReportStatus
REPORT_STATUS_OPEN: ReportStatus
REPORT_STATUS_RESOLVED: ReportStatus
REPORT_STATUS_DISMISSED: ReportStatus
REPORT_STATUS_REVIEWING: ReportStatus
REPORT_CATEGORY_UNSPECIFIED: ReportCategory
REPORT_CATEGORY_HARASSMENT: ReportCategory
REPORT_CATEGORY_INAPPROPRIATE_CONTENT: ReportCategory
REPORT_CATEGORY_SPAM: ReportCategory
REPORT_CATEGORY_SAFETY: ReportCategory
REPORT_CATEGORY_OTHER: ReportCategory
REPORT_SUBJECT_UNSPECIFIED: ReportSubject
REPORT_SUBJECT_ACCOUNT: ReportSubject
REPORT_SUBJECT_GROUP: ReportSubject
REPORT_SUBJECT_PHOTO: ReportSubject
REPORT_SUBJECT_EVENT: ReportSubject
IMAGE_TYPE_UNSPECIFIED: ImageType
IMAGE_TYPE_JPEG: ImageType
IMAGE_TYPE_PNG: ImageType
IMAGE_TYPE_WEBP: ImageType
CHAT_REACTION_KIND_UNSPECIFIED: ChatReactionKind
CHAT_REACTION_KIND_THUMBS_UP: ChatReactionKind
CHAT_REACTION_KIND_HEART: ChatReactionKind
CHAT_REACTION_KIND_LAUGH: ChatReactionKind
CHAT_REACTION_KIND_SURPRISED: ChatReactionKind
CHAT_REACTION_KIND_SAD: ChatReactionKind
CHAT_REACTION_KIND_THANKS: ChatReactionKind

class RuleSet(_message.Message):
    __slots__ = ("registration_minimum_age", "registration_maximum_age", "join_minimum_age", "join_maximum_age", "group_minimum_size", "group_maximum_size", "location_enabled", "images_enabled", "expenses_enabled", "calls_enabled", "events_enabled", "accepted_image_types", "maximum_image_bytes", "group_storage_bytes", "maximum_call_participants", "maximum_call_duration_seconds")
    REGISTRATION_MINIMUM_AGE_FIELD_NUMBER: _ClassVar[int]
    REGISTRATION_MAXIMUM_AGE_FIELD_NUMBER: _ClassVar[int]
    JOIN_MINIMUM_AGE_FIELD_NUMBER: _ClassVar[int]
    JOIN_MAXIMUM_AGE_FIELD_NUMBER: _ClassVar[int]
    GROUP_MINIMUM_SIZE_FIELD_NUMBER: _ClassVar[int]
    GROUP_MAXIMUM_SIZE_FIELD_NUMBER: _ClassVar[int]
    LOCATION_ENABLED_FIELD_NUMBER: _ClassVar[int]
    IMAGES_ENABLED_FIELD_NUMBER: _ClassVar[int]
    EXPENSES_ENABLED_FIELD_NUMBER: _ClassVar[int]
    CALLS_ENABLED_FIELD_NUMBER: _ClassVar[int]
    EVENTS_ENABLED_FIELD_NUMBER: _ClassVar[int]
    ACCEPTED_IMAGE_TYPES_FIELD_NUMBER: _ClassVar[int]
    MAXIMUM_IMAGE_BYTES_FIELD_NUMBER: _ClassVar[int]
    GROUP_STORAGE_BYTES_FIELD_NUMBER: _ClassVar[int]
    MAXIMUM_CALL_PARTICIPANTS_FIELD_NUMBER: _ClassVar[int]
    MAXIMUM_CALL_DURATION_SECONDS_FIELD_NUMBER: _ClassVar[int]
    registration_minimum_age: int
    registration_maximum_age: int
    join_minimum_age: int
    join_maximum_age: int
    group_minimum_size: int
    group_maximum_size: int
    location_enabled: bool
    images_enabled: bool
    expenses_enabled: bool
    calls_enabled: bool
    events_enabled: bool
    accepted_image_types: _containers.RepeatedScalarFieldContainer[ImageType]
    maximum_image_bytes: int
    group_storage_bytes: int
    maximum_call_participants: int
    maximum_call_duration_seconds: int
    def __init__(self, registration_minimum_age: _Optional[int] = ..., registration_maximum_age: _Optional[int] = ..., join_minimum_age: _Optional[int] = ..., join_maximum_age: _Optional[int] = ..., group_minimum_size: _Optional[int] = ..., group_maximum_size: _Optional[int] = ..., location_enabled: _Optional[bool] = ..., images_enabled: _Optional[bool] = ..., expenses_enabled: _Optional[bool] = ..., calls_enabled: _Optional[bool] = ..., events_enabled: _Optional[bool] = ..., accepted_image_types: _Optional[_Iterable[_Union[ImageType, str]]] = ..., maximum_image_bytes: _Optional[int] = ..., group_storage_bytes: _Optional[int] = ..., maximum_call_participants: _Optional[int] = ..., maximum_call_duration_seconds: _Optional[int] = ...) -> None: ...

class RuleRevision(_message.Message):
    __slots__ = ("revision_id", "revision", "scope", "scope_id", "rules", "reason", "author_account_id", "create_time")
    REVISION_ID_FIELD_NUMBER: _ClassVar[int]
    REVISION_FIELD_NUMBER: _ClassVar[int]
    SCOPE_FIELD_NUMBER: _ClassVar[int]
    SCOPE_ID_FIELD_NUMBER: _ClassVar[int]
    RULES_FIELD_NUMBER: _ClassVar[int]
    REASON_FIELD_NUMBER: _ClassVar[int]
    AUTHOR_ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    CREATE_TIME_FIELD_NUMBER: _ClassVar[int]
    revision_id: str
    revision: int
    scope: RuleScope
    scope_id: str
    rules: RuleSet
    reason: str
    author_account_id: str
    create_time: _timestamp_pb2.Timestamp
    def __init__(self, revision_id: _Optional[str] = ..., revision: _Optional[int] = ..., scope: _Optional[_Union[RuleScope, str]] = ..., scope_id: _Optional[str] = ..., rules: _Optional[_Union[RuleSet, _Mapping]] = ..., reason: _Optional[str] = ..., author_account_id: _Optional[str] = ..., create_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class Group(_message.Message):
    __slots__ = ("group_id", "name", "description", "status", "region", "organization_id", "owner_account_id", "member_count", "create_time", "version", "colour", "picture_photo_id", "banner_photo_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    NAME_FIELD_NUMBER: _ClassVar[int]
    DESCRIPTION_FIELD_NUMBER: _ClassVar[int]
    STATUS_FIELD_NUMBER: _ClassVar[int]
    REGION_FIELD_NUMBER: _ClassVar[int]
    ORGANIZATION_ID_FIELD_NUMBER: _ClassVar[int]
    OWNER_ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    MEMBER_COUNT_FIELD_NUMBER: _ClassVar[int]
    CREATE_TIME_FIELD_NUMBER: _ClassVar[int]
    VERSION_FIELD_NUMBER: _ClassVar[int]
    COLOUR_FIELD_NUMBER: _ClassVar[int]
    PICTURE_PHOTO_ID_FIELD_NUMBER: _ClassVar[int]
    BANNER_PHOTO_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    name: str
    description: str
    status: GroupStatus
    region: str
    organization_id: str
    owner_account_id: str
    member_count: int
    create_time: _timestamp_pb2.Timestamp
    version: int
    colour: GroupColour
    picture_photo_id: str
    banner_photo_id: str
    def __init__(self, group_id: _Optional[str] = ..., name: _Optional[str] = ..., description: _Optional[str] = ..., status: _Optional[_Union[GroupStatus, str]] = ..., region: _Optional[str] = ..., organization_id: _Optional[str] = ..., owner_account_id: _Optional[str] = ..., member_count: _Optional[int] = ..., create_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., version: _Optional[int] = ..., colour: _Optional[_Union[GroupColour, str]] = ..., picture_photo_id: _Optional[str] = ..., banner_photo_id: _Optional[str] = ...) -> None: ...

class Member(_message.Message):
    __slots__ = ("account_id", "role", "join_time", "online", "last_seen_time")
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    ROLE_FIELD_NUMBER: _ClassVar[int]
    JOIN_TIME_FIELD_NUMBER: _ClassVar[int]
    ONLINE_FIELD_NUMBER: _ClassVar[int]
    LAST_SEEN_TIME_FIELD_NUMBER: _ClassVar[int]
    account_id: str
    role: MemberRole
    join_time: _timestamp_pb2.Timestamp
    online: bool
    last_seen_time: _timestamp_pb2.Timestamp
    def __init__(self, account_id: _Optional[str] = ..., role: _Optional[_Union[MemberRole, str]] = ..., join_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., online: _Optional[bool] = ..., last_seen_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class ChatReaction(_message.Message):
    __slots__ = ("kind", "account_ids")
    KIND_FIELD_NUMBER: _ClassVar[int]
    ACCOUNT_IDS_FIELD_NUMBER: _ClassVar[int]
    kind: ChatReactionKind
    account_ids: _containers.RepeatedScalarFieldContainer[str]
    def __init__(self, kind: _Optional[_Union[ChatReactionKind, str]] = ..., account_ids: _Optional[_Iterable[str]] = ...) -> None: ...

class ChatQuote(_message.Message):
    __slots__ = ("message_id", "account_id", "text", "photo_id")
    MESSAGE_ID_FIELD_NUMBER: _ClassVar[int]
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    TEXT_FIELD_NUMBER: _ClassVar[int]
    PHOTO_ID_FIELD_NUMBER: _ClassVar[int]
    message_id: str
    account_id: str
    text: str
    photo_id: str
    def __init__(self, message_id: _Optional[str] = ..., account_id: _Optional[str] = ..., text: _Optional[str] = ..., photo_id: _Optional[str] = ...) -> None: ...

class ChatMessage(_message.Message):
    __slots__ = ("message_id", "sequence", "change", "account_id", "text", "create_time", "deleted", "hidden", "quote", "reactions", "edit_time", "photo_id")
    MESSAGE_ID_FIELD_NUMBER: _ClassVar[int]
    SEQUENCE_FIELD_NUMBER: _ClassVar[int]
    CHANGE_FIELD_NUMBER: _ClassVar[int]
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    TEXT_FIELD_NUMBER: _ClassVar[int]
    CREATE_TIME_FIELD_NUMBER: _ClassVar[int]
    DELETED_FIELD_NUMBER: _ClassVar[int]
    HIDDEN_FIELD_NUMBER: _ClassVar[int]
    QUOTE_FIELD_NUMBER: _ClassVar[int]
    REACTIONS_FIELD_NUMBER: _ClassVar[int]
    EDIT_TIME_FIELD_NUMBER: _ClassVar[int]
    PHOTO_ID_FIELD_NUMBER: _ClassVar[int]
    message_id: str
    sequence: int
    change: int
    account_id: str
    text: str
    create_time: _timestamp_pb2.Timestamp
    deleted: bool
    hidden: bool
    quote: ChatQuote
    reactions: _containers.RepeatedCompositeFieldContainer[ChatReaction]
    edit_time: _timestamp_pb2.Timestamp
    photo_id: str
    def __init__(self, message_id: _Optional[str] = ..., sequence: _Optional[int] = ..., change: _Optional[int] = ..., account_id: _Optional[str] = ..., text: _Optional[str] = ..., create_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., deleted: _Optional[bool] = ..., hidden: _Optional[bool] = ..., quote: _Optional[_Union[ChatQuote, _Mapping]] = ..., reactions: _Optional[_Iterable[_Union[ChatReaction, _Mapping]]] = ..., edit_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., photo_id: _Optional[str] = ...) -> None: ...

class UnreadChat(_message.Message):
    __slots__ = ("group_id", "count")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    COUNT_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    count: int
    def __init__(self, group_id: _Optional[str] = ..., count: _Optional[int] = ...) -> None: ...

class BlockedAccount(_message.Message):
    __slots__ = ("account_id", "display_name", "create_time")
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    DISPLAY_NAME_FIELD_NUMBER: _ClassVar[int]
    CREATE_TIME_FIELD_NUMBER: _ClassVar[int]
    account_id: str
    display_name: str
    create_time: _timestamp_pb2.Timestamp
    def __init__(self, account_id: _Optional[str] = ..., display_name: _Optional[str] = ..., create_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class Invitation(_message.Message):
    __slots__ = ("invitation_id", "group_id", "group_name", "inviter_account_id", "channel", "status", "expire_time", "address_hint", "inviter_display_name")
    INVITATION_ID_FIELD_NUMBER: _ClassVar[int]
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    GROUP_NAME_FIELD_NUMBER: _ClassVar[int]
    INVITER_ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    CHANNEL_FIELD_NUMBER: _ClassVar[int]
    STATUS_FIELD_NUMBER: _ClassVar[int]
    EXPIRE_TIME_FIELD_NUMBER: _ClassVar[int]
    ADDRESS_HINT_FIELD_NUMBER: _ClassVar[int]
    INVITER_DISPLAY_NAME_FIELD_NUMBER: _ClassVar[int]
    invitation_id: str
    group_id: str
    group_name: str
    inviter_account_id: str
    channel: InvitationChannel
    status: InvitationStatus
    expire_time: _timestamp_pb2.Timestamp
    address_hint: str
    inviter_display_name: str
    def __init__(self, invitation_id: _Optional[str] = ..., group_id: _Optional[str] = ..., group_name: _Optional[str] = ..., inviter_account_id: _Optional[str] = ..., channel: _Optional[_Union[InvitationChannel, str]] = ..., status: _Optional[_Union[InvitationStatus, str]] = ..., expire_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., address_hint: _Optional[str] = ..., inviter_display_name: _Optional[str] = ...) -> None: ...

class Report(_message.Message):
    __slots__ = ("report_id", "subject", "subject_id", "group_id", "reporter_account_id", "details", "status", "resolution", "create_time", "resolve_time", "category")
    REPORT_ID_FIELD_NUMBER: _ClassVar[int]
    SUBJECT_FIELD_NUMBER: _ClassVar[int]
    SUBJECT_ID_FIELD_NUMBER: _ClassVar[int]
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    REPORTER_ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    DETAILS_FIELD_NUMBER: _ClassVar[int]
    STATUS_FIELD_NUMBER: _ClassVar[int]
    RESOLUTION_FIELD_NUMBER: _ClassVar[int]
    CREATE_TIME_FIELD_NUMBER: _ClassVar[int]
    RESOLVE_TIME_FIELD_NUMBER: _ClassVar[int]
    CATEGORY_FIELD_NUMBER: _ClassVar[int]
    report_id: str
    subject: ReportSubject
    subject_id: str
    group_id: str
    reporter_account_id: str
    details: str
    status: ReportStatus
    resolution: str
    create_time: _timestamp_pb2.Timestamp
    resolve_time: _timestamp_pb2.Timestamp
    category: ReportCategory
    def __init__(self, report_id: _Optional[str] = ..., subject: _Optional[_Union[ReportSubject, str]] = ..., subject_id: _Optional[str] = ..., group_id: _Optional[str] = ..., reporter_account_id: _Optional[str] = ..., details: _Optional[str] = ..., status: _Optional[_Union[ReportStatus, str]] = ..., resolution: _Optional[str] = ..., create_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., resolve_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., category: _Optional[_Union[ReportCategory, str]] = ...) -> None: ...

class AuditEntry(_message.Message):
    __slots__ = ("entry_id", "actor_account_id", "operation", "target_id", "reason", "create_time", "producer", "report_id", "group_id")
    ENTRY_ID_FIELD_NUMBER: _ClassVar[int]
    ACTOR_ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    OPERATION_FIELD_NUMBER: _ClassVar[int]
    TARGET_ID_FIELD_NUMBER: _ClassVar[int]
    REASON_FIELD_NUMBER: _ClassVar[int]
    CREATE_TIME_FIELD_NUMBER: _ClassVar[int]
    PRODUCER_FIELD_NUMBER: _ClassVar[int]
    REPORT_ID_FIELD_NUMBER: _ClassVar[int]
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    entry_id: str
    actor_account_id: str
    operation: _audit_pb2.AuditOperation
    target_id: str
    reason: str
    create_time: _timestamp_pb2.Timestamp
    producer: str
    report_id: str
    group_id: str
    def __init__(self, entry_id: _Optional[str] = ..., actor_account_id: _Optional[str] = ..., operation: _Optional[_Union[_audit_pb2.AuditOperation, str]] = ..., target_id: _Optional[str] = ..., reason: _Optional[str] = ..., create_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., producer: _Optional[str] = ..., report_id: _Optional[str] = ..., group_id: _Optional[str] = ...) -> None: ...

class AuthorizeRequest(_message.Message):
    __slots__ = ("account_id", "group_id", "action")
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    ACTION_FIELD_NUMBER: _ClassVar[int]
    account_id: str
    group_id: str
    action: _actions_pb2.Action
    def __init__(self, account_id: _Optional[str] = ..., group_id: _Optional[str] = ..., action: _Optional[_Union[_actions_pb2.Action, str]] = ...) -> None: ...

class AuthorizeResponse(_message.Message):
    __slots__ = ("allowed", "denial_reason", "group_status", "role", "rules", "rules_revision", "member_account_ids")
    ALLOWED_FIELD_NUMBER: _ClassVar[int]
    DENIAL_REASON_FIELD_NUMBER: _ClassVar[int]
    GROUP_STATUS_FIELD_NUMBER: _ClassVar[int]
    ROLE_FIELD_NUMBER: _ClassVar[int]
    RULES_FIELD_NUMBER: _ClassVar[int]
    RULES_REVISION_FIELD_NUMBER: _ClassVar[int]
    MEMBER_ACCOUNT_IDS_FIELD_NUMBER: _ClassVar[int]
    allowed: bool
    denial_reason: str
    group_status: GroupStatus
    role: MemberRole
    rules: RuleSet
    rules_revision: int
    member_account_ids: _containers.RepeatedScalarFieldContainer[str]
    def __init__(self, allowed: _Optional[bool] = ..., denial_reason: _Optional[str] = ..., group_status: _Optional[_Union[GroupStatus, str]] = ..., role: _Optional[_Union[MemberRole, str]] = ..., rules: _Optional[_Union[RuleSet, _Mapping]] = ..., rules_revision: _Optional[int] = ..., member_account_ids: _Optional[_Iterable[str]] = ...) -> None: ...

class AuthorizeSessionsRequest(_message.Message):
    __slots__ = ("sessions",)
    SESSIONS_FIELD_NUMBER: _ClassVar[int]
    sessions: _containers.RepeatedCompositeFieldContainer[AuthorizeRequest]
    def __init__(self, sessions: _Optional[_Iterable[_Union[AuthorizeRequest, _Mapping]]] = ...) -> None: ...

class SessionDecision(_message.Message):
    __slots__ = ("allowed", "denial_reason")
    ALLOWED_FIELD_NUMBER: _ClassVar[int]
    DENIAL_REASON_FIELD_NUMBER: _ClassVar[int]
    allowed: bool
    denial_reason: str
    def __init__(self, allowed: _Optional[bool] = ..., denial_reason: _Optional[str] = ...) -> None: ...

class AuthorizeSessionsResponse(_message.Message):
    __slots__ = ("decisions",)
    DECISIONS_FIELD_NUMBER: _ClassVar[int]
    decisions: _containers.RepeatedCompositeFieldContainer[SessionDecision]
    def __init__(self, decisions: _Optional[_Iterable[_Union[SessionDecision, _Mapping]]] = ...) -> None: ...

class AuthorizeProfilesRequest(_message.Message):
    __slots__ = ("account_id", "target_account_ids")
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    TARGET_ACCOUNT_IDS_FIELD_NUMBER: _ClassVar[int]
    account_id: str
    target_account_ids: _containers.RepeatedScalarFieldContainer[str]
    def __init__(self, account_id: _Optional[str] = ..., target_account_ids: _Optional[_Iterable[str]] = ...) -> None: ...

class AuthorizeProfilesResponse(_message.Message):
    __slots__ = ("visible_account_ids",)
    VISIBLE_ACCOUNT_IDS_FIELD_NUMBER: _ClassVar[int]
    visible_account_ids: _containers.RepeatedScalarFieldContainer[str]
    def __init__(self, visible_account_ids: _Optional[_Iterable[str]] = ...) -> None: ...

class AuthorizeReportedPhotoRequest(_message.Message):
    __slots__ = ("account_id", "report_id")
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    REPORT_ID_FIELD_NUMBER: _ClassVar[int]
    account_id: str
    report_id: str
    def __init__(self, account_id: _Optional[str] = ..., report_id: _Optional[str] = ...) -> None: ...

class AuthorizeReportedPhotoResponse(_message.Message):
    __slots__ = ("allowed", "denial_reason", "group_id", "photo_id", "organization_id")
    ALLOWED_FIELD_NUMBER: _ClassVar[int]
    DENIAL_REASON_FIELD_NUMBER: _ClassVar[int]
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    PHOTO_ID_FIELD_NUMBER: _ClassVar[int]
    ORGANIZATION_ID_FIELD_NUMBER: _ClassVar[int]
    allowed: bool
    denial_reason: str
    group_id: str
    photo_id: str
    organization_id: str
    def __init__(self, allowed: _Optional[bool] = ..., denial_reason: _Optional[str] = ..., group_id: _Optional[str] = ..., photo_id: _Optional[str] = ..., organization_id: _Optional[str] = ...) -> None: ...

class GetGroupNameRequest(_message.Message):
    __slots__ = ("group_id",)
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    def __init__(self, group_id: _Optional[str] = ...) -> None: ...

class GetGroupNameResponse(_message.Message):
    __slots__ = ("name",)
    NAME_FIELD_NUMBER: _ClassVar[int]
    name: str
    def __init__(self, name: _Optional[str] = ...) -> None: ...

class GetRegistrationRulesRequest(_message.Message):
    __slots__ = ("region", "organization_ids")
    REGION_FIELD_NUMBER: _ClassVar[int]
    ORGANIZATION_IDS_FIELD_NUMBER: _ClassVar[int]
    region: str
    organization_ids: _containers.RepeatedScalarFieldContainer[str]
    def __init__(self, region: _Optional[str] = ..., organization_ids: _Optional[_Iterable[str]] = ...) -> None: ...

class GetRegistrationRulesResponse(_message.Message):
    __slots__ = ("rules", "rules_revision")
    RULES_FIELD_NUMBER: _ClassVar[int]
    RULES_REVISION_FIELD_NUMBER: _ClassVar[int]
    rules: RuleSet
    rules_revision: int
    def __init__(self, rules: _Optional[_Union[RuleSet, _Mapping]] = ..., rules_revision: _Optional[int] = ...) -> None: ...

class CreateGroupRequest(_message.Message):
    __slots__ = ("name", "description", "organization_id")
    NAME_FIELD_NUMBER: _ClassVar[int]
    DESCRIPTION_FIELD_NUMBER: _ClassVar[int]
    ORGANIZATION_ID_FIELD_NUMBER: _ClassVar[int]
    name: str
    description: str
    organization_id: str
    def __init__(self, name: _Optional[str] = ..., description: _Optional[str] = ..., organization_id: _Optional[str] = ...) -> None: ...

class CreateGroupResponse(_message.Message):
    __slots__ = ("group",)
    GROUP_FIELD_NUMBER: _ClassVar[int]
    group: Group
    def __init__(self, group: _Optional[_Union[Group, _Mapping]] = ...) -> None: ...

class ListMyGroupsRequest(_message.Message):
    __slots__ = ("page_size", "page_token")
    PAGE_SIZE_FIELD_NUMBER: _ClassVar[int]
    PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    page_size: int
    page_token: str
    def __init__(self, page_size: _Optional[int] = ..., page_token: _Optional[str] = ...) -> None: ...

class ListMyGroupsResponse(_message.Message):
    __slots__ = ("groups", "next_page_token")
    GROUPS_FIELD_NUMBER: _ClassVar[int]
    NEXT_PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    groups: _containers.RepeatedCompositeFieldContainer[Group]
    next_page_token: str
    def __init__(self, groups: _Optional[_Iterable[_Union[Group, _Mapping]]] = ..., next_page_token: _Optional[str] = ...) -> None: ...

class GetGroupRequest(_message.Message):
    __slots__ = ("group_id",)
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    def __init__(self, group_id: _Optional[str] = ...) -> None: ...

class GetGroupResponse(_message.Message):
    __slots__ = ("group",)
    GROUP_FIELD_NUMBER: _ClassVar[int]
    group: Group
    def __init__(self, group: _Optional[_Union[Group, _Mapping]] = ...) -> None: ...

class UpdateGroupRequest(_message.Message):
    __slots__ = ("group_id", "name", "description", "expected_version", "colour", "picture_photo_id", "banner_photo_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    NAME_FIELD_NUMBER: _ClassVar[int]
    DESCRIPTION_FIELD_NUMBER: _ClassVar[int]
    EXPECTED_VERSION_FIELD_NUMBER: _ClassVar[int]
    COLOUR_FIELD_NUMBER: _ClassVar[int]
    PICTURE_PHOTO_ID_FIELD_NUMBER: _ClassVar[int]
    BANNER_PHOTO_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    name: str
    description: str
    expected_version: int
    colour: GroupColour
    picture_photo_id: str
    banner_photo_id: str
    def __init__(self, group_id: _Optional[str] = ..., name: _Optional[str] = ..., description: _Optional[str] = ..., expected_version: _Optional[int] = ..., colour: _Optional[_Union[GroupColour, str]] = ..., picture_photo_id: _Optional[str] = ..., banner_photo_id: _Optional[str] = ...) -> None: ...

class UpdateGroupResponse(_message.Message):
    __slots__ = ("group",)
    GROUP_FIELD_NUMBER: _ClassVar[int]
    group: Group
    def __init__(self, group: _Optional[_Union[Group, _Mapping]] = ...) -> None: ...

class SendChatMessageRequest(_message.Message):
    __slots__ = ("group_id", "text", "reply_to", "photo_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    TEXT_FIELD_NUMBER: _ClassVar[int]
    REPLY_TO_FIELD_NUMBER: _ClassVar[int]
    PHOTO_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    text: str
    reply_to: str
    photo_id: str
    def __init__(self, group_id: _Optional[str] = ..., text: _Optional[str] = ..., reply_to: _Optional[str] = ..., photo_id: _Optional[str] = ...) -> None: ...

class SendChatMessageResponse(_message.Message):
    __slots__ = ("message",)
    MESSAGE_FIELD_NUMBER: _ClassVar[int]
    message: ChatMessage
    def __init__(self, message: _Optional[_Union[ChatMessage, _Mapping]] = ...) -> None: ...

class ListChatMessagesRequest(_message.Message):
    __slots__ = ("group_id", "page_size", "after_change", "before_sequence")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    PAGE_SIZE_FIELD_NUMBER: _ClassVar[int]
    AFTER_CHANGE_FIELD_NUMBER: _ClassVar[int]
    BEFORE_SEQUENCE_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    page_size: int
    after_change: int
    before_sequence: int
    def __init__(self, group_id: _Optional[str] = ..., page_size: _Optional[int] = ..., after_change: _Optional[int] = ..., before_sequence: _Optional[int] = ...) -> None: ...

class ListChatMessagesResponse(_message.Message):
    __slots__ = ("messages", "latest_change", "more")
    MESSAGES_FIELD_NUMBER: _ClassVar[int]
    LATEST_CHANGE_FIELD_NUMBER: _ClassVar[int]
    MORE_FIELD_NUMBER: _ClassVar[int]
    messages: _containers.RepeatedCompositeFieldContainer[ChatMessage]
    latest_change: int
    more: bool
    def __init__(self, messages: _Optional[_Iterable[_Union[ChatMessage, _Mapping]]] = ..., latest_change: _Optional[int] = ..., more: _Optional[bool] = ...) -> None: ...

class DeleteChatMessageRequest(_message.Message):
    __slots__ = ("group_id", "message_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    MESSAGE_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    message_id: str
    def __init__(self, group_id: _Optional[str] = ..., message_id: _Optional[str] = ...) -> None: ...

class DeleteChatMessageResponse(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class EditChatMessageRequest(_message.Message):
    __slots__ = ("group_id", "message_id", "text")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    MESSAGE_ID_FIELD_NUMBER: _ClassVar[int]
    TEXT_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    message_id: str
    text: str
    def __init__(self, group_id: _Optional[str] = ..., message_id: _Optional[str] = ..., text: _Optional[str] = ...) -> None: ...

class EditChatMessageResponse(_message.Message):
    __slots__ = ("message",)
    MESSAGE_FIELD_NUMBER: _ClassVar[int]
    message: ChatMessage
    def __init__(self, message: _Optional[_Union[ChatMessage, _Mapping]] = ...) -> None: ...

class SetChatReactionRequest(_message.Message):
    __slots__ = ("group_id", "message_id", "kind")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    MESSAGE_ID_FIELD_NUMBER: _ClassVar[int]
    KIND_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    message_id: str
    kind: ChatReactionKind
    def __init__(self, group_id: _Optional[str] = ..., message_id: _Optional[str] = ..., kind: _Optional[_Union[ChatReactionKind, str]] = ...) -> None: ...

class SetChatReactionResponse(_message.Message):
    __slots__ = ("message",)
    MESSAGE_FIELD_NUMBER: _ClassVar[int]
    message: ChatMessage
    def __init__(self, message: _Optional[_Union[ChatMessage, _Mapping]] = ...) -> None: ...

class MarkChatReadRequest(_message.Message):
    __slots__ = ("group_id", "sequence")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    SEQUENCE_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    sequence: int
    def __init__(self, group_id: _Optional[str] = ..., sequence: _Optional[int] = ...) -> None: ...

class MarkChatReadResponse(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class ListUnreadChatsRequest(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class ListUnreadChatsResponse(_message.Message):
    __slots__ = ("chats",)
    CHATS_FIELD_NUMBER: _ClassVar[int]
    chats: _containers.RepeatedCompositeFieldContainer[UnreadChat]
    def __init__(self, chats: _Optional[_Iterable[_Union[UnreadChat, _Mapping]]] = ...) -> None: ...

class BlockAccountRequest(_message.Message):
    __slots__ = ("blocked_account_id", "invitation_id")
    BLOCKED_ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    INVITATION_ID_FIELD_NUMBER: _ClassVar[int]
    blocked_account_id: str
    invitation_id: str
    def __init__(self, blocked_account_id: _Optional[str] = ..., invitation_id: _Optional[str] = ...) -> None: ...

class BlockAccountResponse(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class UnblockAccountRequest(_message.Message):
    __slots__ = ("account_id",)
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    account_id: str
    def __init__(self, account_id: _Optional[str] = ...) -> None: ...

class UnblockAccountResponse(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class ListBlockedAccountsRequest(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class ListBlockedAccountsResponse(_message.Message):
    __slots__ = ("accounts",)
    ACCOUNTS_FIELD_NUMBER: _ClassVar[int]
    accounts: _containers.RepeatedCompositeFieldContainer[BlockedAccount]
    def __init__(self, accounts: _Optional[_Iterable[_Union[BlockedAccount, _Mapping]]] = ...) -> None: ...

class ReportPresenceRequest(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class ReportPresenceResponse(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class CloseGroupRequest(_message.Message):
    __slots__ = ("group_id",)
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    def __init__(self, group_id: _Optional[str] = ...) -> None: ...

class CloseGroupResponse(_message.Message):
    __slots__ = ("group",)
    GROUP_FIELD_NUMBER: _ClassVar[int]
    group: Group
    def __init__(self, group: _Optional[_Union[Group, _Mapping]] = ...) -> None: ...

class ListMembersRequest(_message.Message):
    __slots__ = ("group_id", "page_size", "page_token")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    PAGE_SIZE_FIELD_NUMBER: _ClassVar[int]
    PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    page_size: int
    page_token: str
    def __init__(self, group_id: _Optional[str] = ..., page_size: _Optional[int] = ..., page_token: _Optional[str] = ...) -> None: ...

class ListMembersResponse(_message.Message):
    __slots__ = ("members", "next_page_token")
    MEMBERS_FIELD_NUMBER: _ClassVar[int]
    NEXT_PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    members: _containers.RepeatedCompositeFieldContainer[Member]
    next_page_token: str
    def __init__(self, members: _Optional[_Iterable[_Union[Member, _Mapping]]] = ..., next_page_token: _Optional[str] = ...) -> None: ...

class RemoveMemberRequest(_message.Message):
    __slots__ = ("group_id", "account_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    account_id: str
    def __init__(self, group_id: _Optional[str] = ..., account_id: _Optional[str] = ...) -> None: ...

class RemoveMemberResponse(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class LeaveGroupRequest(_message.Message):
    __slots__ = ("group_id",)
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    def __init__(self, group_id: _Optional[str] = ...) -> None: ...

class LeaveGroupResponse(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class TransferOwnershipRequest(_message.Message):
    __slots__ = ("group_id", "new_owner_account_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    NEW_OWNER_ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    new_owner_account_id: str
    def __init__(self, group_id: _Optional[str] = ..., new_owner_account_id: _Optional[str] = ...) -> None: ...

class TransferOwnershipResponse(_message.Message):
    __slots__ = ("group",)
    GROUP_FIELD_NUMBER: _ClassVar[int]
    group: Group
    def __init__(self, group: _Optional[_Union[Group, _Mapping]] = ...) -> None: ...

class GetEffectiveRulesRequest(_message.Message):
    __slots__ = ("group_id",)
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    def __init__(self, group_id: _Optional[str] = ...) -> None: ...

class GetEffectiveRulesResponse(_message.Message):
    __slots__ = ("rules", "rules_revision")
    RULES_FIELD_NUMBER: _ClassVar[int]
    RULES_REVISION_FIELD_NUMBER: _ClassVar[int]
    rules: RuleSet
    rules_revision: int
    def __init__(self, rules: _Optional[_Union[RuleSet, _Mapping]] = ..., rules_revision: _Optional[int] = ...) -> None: ...

class CreateInvitationRequest(_message.Message):
    __slots__ = ("group_id", "channel", "address")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    CHANNEL_FIELD_NUMBER: _ClassVar[int]
    ADDRESS_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    channel: InvitationChannel
    address: str
    def __init__(self, group_id: _Optional[str] = ..., channel: _Optional[_Union[InvitationChannel, str]] = ..., address: _Optional[str] = ...) -> None: ...

class CreateInvitationResponse(_message.Message):
    __slots__ = ("invitation", "token")
    INVITATION_FIELD_NUMBER: _ClassVar[int]
    TOKEN_FIELD_NUMBER: _ClassVar[int]
    invitation: Invitation
    token: str
    def __init__(self, invitation: _Optional[_Union[Invitation, _Mapping]] = ..., token: _Optional[str] = ...) -> None: ...

class ListGroupInvitationsRequest(_message.Message):
    __slots__ = ("group_id", "status", "page_size", "page_token")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    STATUS_FIELD_NUMBER: _ClassVar[int]
    PAGE_SIZE_FIELD_NUMBER: _ClassVar[int]
    PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    status: InvitationStatus
    page_size: int
    page_token: str
    def __init__(self, group_id: _Optional[str] = ..., status: _Optional[_Union[InvitationStatus, str]] = ..., page_size: _Optional[int] = ..., page_token: _Optional[str] = ...) -> None: ...

class ListGroupInvitationsResponse(_message.Message):
    __slots__ = ("invitations", "next_page_token")
    INVITATIONS_FIELD_NUMBER: _ClassVar[int]
    NEXT_PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    invitations: _containers.RepeatedCompositeFieldContainer[Invitation]
    next_page_token: str
    def __init__(self, invitations: _Optional[_Iterable[_Union[Invitation, _Mapping]]] = ..., next_page_token: _Optional[str] = ...) -> None: ...

class RevokeInvitationRequest(_message.Message):
    __slots__ = ("group_id", "invitation_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    INVITATION_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    invitation_id: str
    def __init__(self, group_id: _Optional[str] = ..., invitation_id: _Optional[str] = ...) -> None: ...

class RevokeInvitationResponse(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class ListMyInvitationsRequest(_message.Message):
    __slots__ = ("page_size", "page_token")
    PAGE_SIZE_FIELD_NUMBER: _ClassVar[int]
    PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    page_size: int
    page_token: str
    def __init__(self, page_size: _Optional[int] = ..., page_token: _Optional[str] = ...) -> None: ...

class ListMyInvitationsResponse(_message.Message):
    __slots__ = ("invitations", "next_page_token")
    INVITATIONS_FIELD_NUMBER: _ClassVar[int]
    NEXT_PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    invitations: _containers.RepeatedCompositeFieldContainer[Invitation]
    next_page_token: str
    def __init__(self, invitations: _Optional[_Iterable[_Union[Invitation, _Mapping]]] = ..., next_page_token: _Optional[str] = ...) -> None: ...

class ResolveInvitationRequest(_message.Message):
    __slots__ = ("token",)
    TOKEN_FIELD_NUMBER: _ClassVar[int]
    token: str
    def __init__(self, token: _Optional[str] = ...) -> None: ...

class ResolveInvitationResponse(_message.Message):
    __slots__ = ("invitation", "member_count")
    INVITATION_FIELD_NUMBER: _ClassVar[int]
    MEMBER_COUNT_FIELD_NUMBER: _ClassVar[int]
    invitation: Invitation
    member_count: int
    def __init__(self, invitation: _Optional[_Union[Invitation, _Mapping]] = ..., member_count: _Optional[int] = ...) -> None: ...

class AcceptInvitationRequest(_message.Message):
    __slots__ = ("invitation_id", "token")
    INVITATION_ID_FIELD_NUMBER: _ClassVar[int]
    TOKEN_FIELD_NUMBER: _ClassVar[int]
    invitation_id: str
    token: str
    def __init__(self, invitation_id: _Optional[str] = ..., token: _Optional[str] = ...) -> None: ...

class AcceptInvitationResponse(_message.Message):
    __slots__ = ("group",)
    GROUP_FIELD_NUMBER: _ClassVar[int]
    group: Group
    def __init__(self, group: _Optional[_Union[Group, _Mapping]] = ...) -> None: ...

class DeclineInvitationRequest(_message.Message):
    __slots__ = ("invitation_id", "token")
    INVITATION_ID_FIELD_NUMBER: _ClassVar[int]
    TOKEN_FIELD_NUMBER: _ClassVar[int]
    invitation_id: str
    token: str
    def __init__(self, invitation_id: _Optional[str] = ..., token: _Optional[str] = ...) -> None: ...

class DeclineInvitationResponse(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class CreateReportRequest(_message.Message):
    __slots__ = ("subject", "subject_id", "group_id", "details", "category")
    SUBJECT_FIELD_NUMBER: _ClassVar[int]
    SUBJECT_ID_FIELD_NUMBER: _ClassVar[int]
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    DETAILS_FIELD_NUMBER: _ClassVar[int]
    CATEGORY_FIELD_NUMBER: _ClassVar[int]
    subject: ReportSubject
    subject_id: str
    group_id: str
    details: str
    category: ReportCategory
    def __init__(self, subject: _Optional[_Union[ReportSubject, str]] = ..., subject_id: _Optional[str] = ..., group_id: _Optional[str] = ..., details: _Optional[str] = ..., category: _Optional[_Union[ReportCategory, str]] = ...) -> None: ...

class CreateReportResponse(_message.Message):
    __slots__ = ("report",)
    REPORT_FIELD_NUMBER: _ClassVar[int]
    report: Report
    def __init__(self, report: _Optional[_Union[Report, _Mapping]] = ...) -> None: ...

class AdminListGroupsRequest(_message.Message):
    __slots__ = ("organization_id", "region", "status", "query", "page_size", "page_token")
    ORGANIZATION_ID_FIELD_NUMBER: _ClassVar[int]
    REGION_FIELD_NUMBER: _ClassVar[int]
    STATUS_FIELD_NUMBER: _ClassVar[int]
    QUERY_FIELD_NUMBER: _ClassVar[int]
    PAGE_SIZE_FIELD_NUMBER: _ClassVar[int]
    PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    organization_id: str
    region: str
    status: GroupStatus
    query: str
    page_size: int
    page_token: str
    def __init__(self, organization_id: _Optional[str] = ..., region: _Optional[str] = ..., status: _Optional[_Union[GroupStatus, str]] = ..., query: _Optional[str] = ..., page_size: _Optional[int] = ..., page_token: _Optional[str] = ...) -> None: ...

class AdminListGroupsResponse(_message.Message):
    __slots__ = ("groups", "next_page_token")
    GROUPS_FIELD_NUMBER: _ClassVar[int]
    NEXT_PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    groups: _containers.RepeatedCompositeFieldContainer[Group]
    next_page_token: str
    def __init__(self, groups: _Optional[_Iterable[_Union[Group, _Mapping]]] = ..., next_page_token: _Optional[str] = ...) -> None: ...

class AdminGetGroupRequest(_message.Message):
    __slots__ = ("group_id",)
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    def __init__(self, group_id: _Optional[str] = ...) -> None: ...

class AdminGetGroupResponse(_message.Message):
    __slots__ = ("group", "members")
    GROUP_FIELD_NUMBER: _ClassVar[int]
    MEMBERS_FIELD_NUMBER: _ClassVar[int]
    group: Group
    members: _containers.RepeatedCompositeFieldContainer[Member]
    def __init__(self, group: _Optional[_Union[Group, _Mapping]] = ..., members: _Optional[_Iterable[_Union[Member, _Mapping]]] = ...) -> None: ...

class SuspendGroupRequest(_message.Message):
    __slots__ = ("group_id", "reason")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    REASON_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    reason: str
    def __init__(self, group_id: _Optional[str] = ..., reason: _Optional[str] = ...) -> None: ...

class SuspendGroupResponse(_message.Message):
    __slots__ = ("group",)
    GROUP_FIELD_NUMBER: _ClassVar[int]
    group: Group
    def __init__(self, group: _Optional[_Union[Group, _Mapping]] = ...) -> None: ...

class ReinstateGroupRequest(_message.Message):
    __slots__ = ("group_id", "reason")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    REASON_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    reason: str
    def __init__(self, group_id: _Optional[str] = ..., reason: _Optional[str] = ...) -> None: ...

class ReinstateGroupResponse(_message.Message):
    __slots__ = ("group",)
    GROUP_FIELD_NUMBER: _ClassVar[int]
    group: Group
    def __init__(self, group: _Optional[_Union[Group, _Mapping]] = ...) -> None: ...

class GetActiveRulesRequest(_message.Message):
    __slots__ = ("scope", "scope_id")
    SCOPE_FIELD_NUMBER: _ClassVar[int]
    SCOPE_ID_FIELD_NUMBER: _ClassVar[int]
    scope: RuleScope
    scope_id: str
    def __init__(self, scope: _Optional[_Union[RuleScope, str]] = ..., scope_id: _Optional[str] = ...) -> None: ...

class GetActiveRulesResponse(_message.Message):
    __slots__ = ("active", "effective")
    ACTIVE_FIELD_NUMBER: _ClassVar[int]
    EFFECTIVE_FIELD_NUMBER: _ClassVar[int]
    active: RuleRevision
    effective: RuleSet
    def __init__(self, active: _Optional[_Union[RuleRevision, _Mapping]] = ..., effective: _Optional[_Union[RuleSet, _Mapping]] = ...) -> None: ...

class ListRuleRevisionsRequest(_message.Message):
    __slots__ = ("scope", "scope_id", "page_size", "page_token")
    SCOPE_FIELD_NUMBER: _ClassVar[int]
    SCOPE_ID_FIELD_NUMBER: _ClassVar[int]
    PAGE_SIZE_FIELD_NUMBER: _ClassVar[int]
    PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    scope: RuleScope
    scope_id: str
    page_size: int
    page_token: str
    def __init__(self, scope: _Optional[_Union[RuleScope, str]] = ..., scope_id: _Optional[str] = ..., page_size: _Optional[int] = ..., page_token: _Optional[str] = ...) -> None: ...

class ListRuleRevisionsResponse(_message.Message):
    __slots__ = ("revisions", "next_page_token")
    REVISIONS_FIELD_NUMBER: _ClassVar[int]
    NEXT_PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    revisions: _containers.RepeatedCompositeFieldContainer[RuleRevision]
    next_page_token: str
    def __init__(self, revisions: _Optional[_Iterable[_Union[RuleRevision, _Mapping]]] = ..., next_page_token: _Optional[str] = ...) -> None: ...

class CreateRuleRevisionRequest(_message.Message):
    __slots__ = ("scope", "scope_id", "rules", "expected_revision", "reason")
    SCOPE_FIELD_NUMBER: _ClassVar[int]
    SCOPE_ID_FIELD_NUMBER: _ClassVar[int]
    RULES_FIELD_NUMBER: _ClassVar[int]
    EXPECTED_REVISION_FIELD_NUMBER: _ClassVar[int]
    REASON_FIELD_NUMBER: _ClassVar[int]
    scope: RuleScope
    scope_id: str
    rules: RuleSet
    expected_revision: int
    reason: str
    def __init__(self, scope: _Optional[_Union[RuleScope, str]] = ..., scope_id: _Optional[str] = ..., rules: _Optional[_Union[RuleSet, _Mapping]] = ..., expected_revision: _Optional[int] = ..., reason: _Optional[str] = ...) -> None: ...

class CreateRuleRevisionResponse(_message.Message):
    __slots__ = ("revision", "effective")
    REVISION_FIELD_NUMBER: _ClassVar[int]
    EFFECTIVE_FIELD_NUMBER: _ClassVar[int]
    revision: RuleRevision
    effective: RuleSet
    def __init__(self, revision: _Optional[_Union[RuleRevision, _Mapping]] = ..., effective: _Optional[_Union[RuleSet, _Mapping]] = ...) -> None: ...

class ListReportsRequest(_message.Message):
    __slots__ = ("status", "organization_id", "page_size", "page_token")
    STATUS_FIELD_NUMBER: _ClassVar[int]
    ORGANIZATION_ID_FIELD_NUMBER: _ClassVar[int]
    PAGE_SIZE_FIELD_NUMBER: _ClassVar[int]
    PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    status: ReportStatus
    organization_id: str
    page_size: int
    page_token: str
    def __init__(self, status: _Optional[_Union[ReportStatus, str]] = ..., organization_id: _Optional[str] = ..., page_size: _Optional[int] = ..., page_token: _Optional[str] = ...) -> None: ...

class ListReportsResponse(_message.Message):
    __slots__ = ("reports", "next_page_token")
    REPORTS_FIELD_NUMBER: _ClassVar[int]
    NEXT_PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    reports: _containers.RepeatedCompositeFieldContainer[Report]
    next_page_token: str
    def __init__(self, reports: _Optional[_Iterable[_Union[Report, _Mapping]]] = ..., next_page_token: _Optional[str] = ...) -> None: ...

class GetReportRequest(_message.Message):
    __slots__ = ("report_id",)
    REPORT_ID_FIELD_NUMBER: _ClassVar[int]
    report_id: str
    def __init__(self, report_id: _Optional[str] = ...) -> None: ...

class GetReportResponse(_message.Message):
    __slots__ = ("report",)
    REPORT_FIELD_NUMBER: _ClassVar[int]
    report: Report
    def __init__(self, report: _Optional[_Union[Report, _Mapping]] = ...) -> None: ...

class StartReportReviewRequest(_message.Message):
    __slots__ = ("report_id",)
    REPORT_ID_FIELD_NUMBER: _ClassVar[int]
    report_id: str
    def __init__(self, report_id: _Optional[str] = ...) -> None: ...

class StartReportReviewResponse(_message.Message):
    __slots__ = ("report",)
    REPORT_FIELD_NUMBER: _ClassVar[int]
    report: Report
    def __init__(self, report: _Optional[_Union[Report, _Mapping]] = ...) -> None: ...

class ResolveReportRequest(_message.Message):
    __slots__ = ("report_id", "status", "resolution")
    REPORT_ID_FIELD_NUMBER: _ClassVar[int]
    STATUS_FIELD_NUMBER: _ClassVar[int]
    RESOLUTION_FIELD_NUMBER: _ClassVar[int]
    report_id: str
    status: ReportStatus
    resolution: str
    def __init__(self, report_id: _Optional[str] = ..., status: _Optional[_Union[ReportStatus, str]] = ..., resolution: _Optional[str] = ...) -> None: ...

class ResolveReportResponse(_message.Message):
    __slots__ = ("report",)
    REPORT_FIELD_NUMBER: _ClassVar[int]
    report: Report
    def __init__(self, report: _Optional[_Union[Report, _Mapping]] = ...) -> None: ...

class ListAuditEntriesRequest(_message.Message):
    __slots__ = ("organization_id", "target_id", "page_size", "page_token")
    ORGANIZATION_ID_FIELD_NUMBER: _ClassVar[int]
    TARGET_ID_FIELD_NUMBER: _ClassVar[int]
    PAGE_SIZE_FIELD_NUMBER: _ClassVar[int]
    PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    organization_id: str
    target_id: str
    page_size: int
    page_token: str
    def __init__(self, organization_id: _Optional[str] = ..., target_id: _Optional[str] = ..., page_size: _Optional[int] = ..., page_token: _Optional[str] = ...) -> None: ...

class ListAuditEntriesResponse(_message.Message):
    __slots__ = ("entries", "next_page_token")
    ENTRIES_FIELD_NUMBER: _ClassVar[int]
    NEXT_PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    entries: _containers.RepeatedCompositeFieldContainer[AuditEntry]
    next_page_token: str
    def __init__(self, entries: _Optional[_Iterable[_Union[AuditEntry, _Mapping]]] = ..., next_page_token: _Optional[str] = ...) -> None: ...
