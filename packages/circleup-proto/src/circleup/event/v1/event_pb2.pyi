import datetime

from circleup.call.v1 import call_pb2 as _call_pb2
from circleup.common.v1 import options_pb2 as _options_pb2
from google.protobuf import timestamp_pb2 as _timestamp_pb2
from google.protobuf.internal import containers as _containers
from google.protobuf.internal import enum_type_wrapper as _enum_type_wrapper
from google.protobuf import descriptor as _descriptor
from google.protobuf import message as _message
from collections.abc import Iterable as _Iterable, Mapping as _Mapping
from typing import ClassVar as _ClassVar, Optional as _Optional, Union as _Union

DESCRIPTOR: _descriptor.FileDescriptor

class EventStatus(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    EVENT_STATUS_UNSPECIFIED: _ClassVar[EventStatus]
    EVENT_STATUS_SCHEDULED: _ClassVar[EventStatus]
    EVENT_STATUS_STARTED: _ClassVar[EventStatus]
    EVENT_STATUS_CANCELLED: _ClassVar[EventStatus]
    EVENT_STATUS_ENDED: _ClassVar[EventStatus]

class RsvpAnswer(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    RSVP_ANSWER_UNSPECIFIED: _ClassVar[RsvpAnswer]
    RSVP_ANSWER_YES: _ClassVar[RsvpAnswer]
    RSVP_ANSWER_NO: _ClassVar[RsvpAnswer]
    RSVP_ANSWER_MAYBE: _ClassVar[RsvpAnswer]

class StartAction(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    START_ACTION_UNSPECIFIED: _ClassVar[StartAction]
    START_ACTION_NOTIFY: _ClassVar[StartAction]
    START_ACTION_CALL: _ClassVar[StartAction]

class JourneyStep(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    JOURNEY_STEP_UNSPECIFIED: _ClassVar[JourneyStep]
    JOURNEY_STEP_NONE: _ClassVar[JourneyStep]
    JOURNEY_STEP_ON_THE_WAY: _ClassVar[JourneyStep]
    JOURNEY_STEP_ARRIVED: _ClassVar[JourneyStep]
EVENT_STATUS_UNSPECIFIED: EventStatus
EVENT_STATUS_SCHEDULED: EventStatus
EVENT_STATUS_STARTED: EventStatus
EVENT_STATUS_CANCELLED: EventStatus
EVENT_STATUS_ENDED: EventStatus
RSVP_ANSWER_UNSPECIFIED: RsvpAnswer
RSVP_ANSWER_YES: RsvpAnswer
RSVP_ANSWER_NO: RsvpAnswer
RSVP_ANSWER_MAYBE: RsvpAnswer
START_ACTION_UNSPECIFIED: StartAction
START_ACTION_NOTIFY: StartAction
START_ACTION_CALL: StartAction
JOURNEY_STEP_UNSPECIFIED: JourneyStep
JOURNEY_STEP_NONE: JourneyStep
JOURNEY_STEP_ON_THE_WAY: JourneyStep
JOURNEY_STEP_ARRIVED: JourneyStep

class Place(_message.Message):
    __slots__ = ("name", "address", "latitude", "longitude")
    NAME_FIELD_NUMBER: _ClassVar[int]
    ADDRESS_FIELD_NUMBER: _ClassVar[int]
    LATITUDE_FIELD_NUMBER: _ClassVar[int]
    LONGITUDE_FIELD_NUMBER: _ClassVar[int]
    name: str
    address: str
    latitude: float
    longitude: float
    def __init__(self, name: _Optional[str] = ..., address: _Optional[str] = ..., latitude: _Optional[float] = ..., longitude: _Optional[float] = ...) -> None: ...

class RsvpCounts(_message.Message):
    __slots__ = ("yes", "no", "maybe")
    YES_FIELD_NUMBER: _ClassVar[int]
    NO_FIELD_NUMBER: _ClassVar[int]
    MAYBE_FIELD_NUMBER: _ClassVar[int]
    yes: int
    no: int
    maybe: int
    def __init__(self, yes: _Optional[int] = ..., no: _Optional[int] = ..., maybe: _Optional[int] = ...) -> None: ...

class Event(_message.Message):
    __slots__ = ("event_id", "group_id", "title", "description", "place", "start_time", "end_time", "time_zone", "status", "start_action", "reminder_minutes_before", "creator_account_id", "rsvp_counts", "my_rsvp", "version", "call_kind")
    EVENT_ID_FIELD_NUMBER: _ClassVar[int]
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    TITLE_FIELD_NUMBER: _ClassVar[int]
    DESCRIPTION_FIELD_NUMBER: _ClassVar[int]
    PLACE_FIELD_NUMBER: _ClassVar[int]
    START_TIME_FIELD_NUMBER: _ClassVar[int]
    END_TIME_FIELD_NUMBER: _ClassVar[int]
    TIME_ZONE_FIELD_NUMBER: _ClassVar[int]
    STATUS_FIELD_NUMBER: _ClassVar[int]
    START_ACTION_FIELD_NUMBER: _ClassVar[int]
    REMINDER_MINUTES_BEFORE_FIELD_NUMBER: _ClassVar[int]
    CREATOR_ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    RSVP_COUNTS_FIELD_NUMBER: _ClassVar[int]
    MY_RSVP_FIELD_NUMBER: _ClassVar[int]
    VERSION_FIELD_NUMBER: _ClassVar[int]
    CALL_KIND_FIELD_NUMBER: _ClassVar[int]
    event_id: str
    group_id: str
    title: str
    description: str
    place: Place
    start_time: _timestamp_pb2.Timestamp
    end_time: _timestamp_pb2.Timestamp
    time_zone: str
    status: EventStatus
    start_action: StartAction
    reminder_minutes_before: _containers.RepeatedScalarFieldContainer[int]
    creator_account_id: str
    rsvp_counts: RsvpCounts
    my_rsvp: RsvpAnswer
    version: int
    call_kind: _call_pb2.CallKind
    def __init__(self, event_id: _Optional[str] = ..., group_id: _Optional[str] = ..., title: _Optional[str] = ..., description: _Optional[str] = ..., place: _Optional[_Union[Place, _Mapping]] = ..., start_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., end_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., time_zone: _Optional[str] = ..., status: _Optional[_Union[EventStatus, str]] = ..., start_action: _Optional[_Union[StartAction, str]] = ..., reminder_minutes_before: _Optional[_Iterable[int]] = ..., creator_account_id: _Optional[str] = ..., rsvp_counts: _Optional[_Union[RsvpCounts, _Mapping]] = ..., my_rsvp: _Optional[_Union[RsvpAnswer, str]] = ..., version: _Optional[int] = ..., call_kind: _Optional[_Union[_call_pb2.CallKind, str]] = ...) -> None: ...

class Rsvp(_message.Message):
    __slots__ = ("account_id", "answer", "answer_time")
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    ANSWER_FIELD_NUMBER: _ClassVar[int]
    ANSWER_TIME_FIELD_NUMBER: _ClassVar[int]
    account_id: str
    answer: RsvpAnswer
    answer_time: _timestamp_pb2.Timestamp
    def __init__(self, account_id: _Optional[str] = ..., answer: _Optional[_Union[RsvpAnswer, str]] = ..., answer_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class Journey(_message.Message):
    __slots__ = ("account_id", "step", "leave_time", "arrive_time")
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    STEP_FIELD_NUMBER: _ClassVar[int]
    LEAVE_TIME_FIELD_NUMBER: _ClassVar[int]
    ARRIVE_TIME_FIELD_NUMBER: _ClassVar[int]
    account_id: str
    step: JourneyStep
    leave_time: _timestamp_pb2.Timestamp
    arrive_time: _timestamp_pb2.Timestamp
    def __init__(self, account_id: _Optional[str] = ..., step: _Optional[_Union[JourneyStep, str]] = ..., leave_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., arrive_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class CircleDay(_message.Message):
    __slots__ = ("journeys", "journey_open_time", "journey_close_time", "photo_start_time", "photo_end_time", "expense_start_time", "expense_end_time")
    JOURNEYS_FIELD_NUMBER: _ClassVar[int]
    JOURNEY_OPEN_TIME_FIELD_NUMBER: _ClassVar[int]
    JOURNEY_CLOSE_TIME_FIELD_NUMBER: _ClassVar[int]
    PHOTO_START_TIME_FIELD_NUMBER: _ClassVar[int]
    PHOTO_END_TIME_FIELD_NUMBER: _ClassVar[int]
    EXPENSE_START_TIME_FIELD_NUMBER: _ClassVar[int]
    EXPENSE_END_TIME_FIELD_NUMBER: _ClassVar[int]
    journeys: _containers.RepeatedCompositeFieldContainer[Journey]
    journey_open_time: _timestamp_pb2.Timestamp
    journey_close_time: _timestamp_pb2.Timestamp
    photo_start_time: _timestamp_pb2.Timestamp
    photo_end_time: _timestamp_pb2.Timestamp
    expense_start_time: _timestamp_pb2.Timestamp
    expense_end_time: _timestamp_pb2.Timestamp
    def __init__(self, journeys: _Optional[_Iterable[_Union[Journey, _Mapping]]] = ..., journey_open_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., journey_close_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., photo_start_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., photo_end_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., expense_start_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., expense_end_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class PollOption(_message.Message):
    __slots__ = ("option_id", "text", "votes")
    OPTION_ID_FIELD_NUMBER: _ClassVar[int]
    TEXT_FIELD_NUMBER: _ClassVar[int]
    VOTES_FIELD_NUMBER: _ClassVar[int]
    option_id: str
    text: str
    votes: int
    def __init__(self, option_id: _Optional[str] = ..., text: _Optional[str] = ..., votes: _Optional[int] = ...) -> None: ...

class Poll(_message.Message):
    __slots__ = ("poll_id", "group_id", "question", "options", "creator_account_id", "closed", "create_time", "my_option_id", "leading_option_ids", "event_id")
    POLL_ID_FIELD_NUMBER: _ClassVar[int]
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    QUESTION_FIELD_NUMBER: _ClassVar[int]
    OPTIONS_FIELD_NUMBER: _ClassVar[int]
    CREATOR_ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    CLOSED_FIELD_NUMBER: _ClassVar[int]
    CREATE_TIME_FIELD_NUMBER: _ClassVar[int]
    MY_OPTION_ID_FIELD_NUMBER: _ClassVar[int]
    LEADING_OPTION_IDS_FIELD_NUMBER: _ClassVar[int]
    EVENT_ID_FIELD_NUMBER: _ClassVar[int]
    poll_id: str
    group_id: str
    question: str
    options: _containers.RepeatedCompositeFieldContainer[PollOption]
    creator_account_id: str
    closed: bool
    create_time: _timestamp_pb2.Timestamp
    my_option_id: str
    leading_option_ids: _containers.RepeatedScalarFieldContainer[str]
    event_id: str
    def __init__(self, poll_id: _Optional[str] = ..., group_id: _Optional[str] = ..., question: _Optional[str] = ..., options: _Optional[_Iterable[_Union[PollOption, _Mapping]]] = ..., creator_account_id: _Optional[str] = ..., closed: _Optional[bool] = ..., create_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., my_option_id: _Optional[str] = ..., leading_option_ids: _Optional[_Iterable[str]] = ..., event_id: _Optional[str] = ...) -> None: ...

class CreatePollRequest(_message.Message):
    __slots__ = ("group_id", "question", "options")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    QUESTION_FIELD_NUMBER: _ClassVar[int]
    OPTIONS_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    question: str
    options: _containers.RepeatedScalarFieldContainer[str]
    def __init__(self, group_id: _Optional[str] = ..., question: _Optional[str] = ..., options: _Optional[_Iterable[str]] = ...) -> None: ...

class CreatePollResponse(_message.Message):
    __slots__ = ("poll",)
    POLL_FIELD_NUMBER: _ClassVar[int]
    poll: Poll
    def __init__(self, poll: _Optional[_Union[Poll, _Mapping]] = ...) -> None: ...

class ListPollsRequest(_message.Message):
    __slots__ = ("group_id", "page_size", "page_token")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    PAGE_SIZE_FIELD_NUMBER: _ClassVar[int]
    PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    page_size: int
    page_token: str
    def __init__(self, group_id: _Optional[str] = ..., page_size: _Optional[int] = ..., page_token: _Optional[str] = ...) -> None: ...

class ListPollsResponse(_message.Message):
    __slots__ = ("polls", "next_page_token")
    POLLS_FIELD_NUMBER: _ClassVar[int]
    NEXT_PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    polls: _containers.RepeatedCompositeFieldContainer[Poll]
    next_page_token: str
    def __init__(self, polls: _Optional[_Iterable[_Union[Poll, _Mapping]]] = ..., next_page_token: _Optional[str] = ...) -> None: ...

class VotePollRequest(_message.Message):
    __slots__ = ("group_id", "poll_id", "option_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    POLL_ID_FIELD_NUMBER: _ClassVar[int]
    OPTION_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    poll_id: str
    option_id: str
    def __init__(self, group_id: _Optional[str] = ..., poll_id: _Optional[str] = ..., option_id: _Optional[str] = ...) -> None: ...

class VotePollResponse(_message.Message):
    __slots__ = ("poll",)
    POLL_FIELD_NUMBER: _ClassVar[int]
    poll: Poll
    def __init__(self, poll: _Optional[_Union[Poll, _Mapping]] = ...) -> None: ...

class ClosePollRequest(_message.Message):
    __slots__ = ("group_id", "poll_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    POLL_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    poll_id: str
    def __init__(self, group_id: _Optional[str] = ..., poll_id: _Optional[str] = ...) -> None: ...

class ClosePollResponse(_message.Message):
    __slots__ = ("poll",)
    POLL_FIELD_NUMBER: _ClassVar[int]
    poll: Poll
    def __init__(self, poll: _Optional[_Union[Poll, _Mapping]] = ...) -> None: ...

class CreateEventRequest(_message.Message):
    __slots__ = ("group_id", "title", "description", "place", "start_time", "end_time", "time_zone", "start_action", "reminder_minutes_before", "call_kind", "poll_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    TITLE_FIELD_NUMBER: _ClassVar[int]
    DESCRIPTION_FIELD_NUMBER: _ClassVar[int]
    PLACE_FIELD_NUMBER: _ClassVar[int]
    START_TIME_FIELD_NUMBER: _ClassVar[int]
    END_TIME_FIELD_NUMBER: _ClassVar[int]
    TIME_ZONE_FIELD_NUMBER: _ClassVar[int]
    START_ACTION_FIELD_NUMBER: _ClassVar[int]
    REMINDER_MINUTES_BEFORE_FIELD_NUMBER: _ClassVar[int]
    CALL_KIND_FIELD_NUMBER: _ClassVar[int]
    POLL_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    title: str
    description: str
    place: Place
    start_time: _timestamp_pb2.Timestamp
    end_time: _timestamp_pb2.Timestamp
    time_zone: str
    start_action: StartAction
    reminder_minutes_before: _containers.RepeatedScalarFieldContainer[int]
    call_kind: _call_pb2.CallKind
    poll_id: str
    def __init__(self, group_id: _Optional[str] = ..., title: _Optional[str] = ..., description: _Optional[str] = ..., place: _Optional[_Union[Place, _Mapping]] = ..., start_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., end_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., time_zone: _Optional[str] = ..., start_action: _Optional[_Union[StartAction, str]] = ..., reminder_minutes_before: _Optional[_Iterable[int]] = ..., call_kind: _Optional[_Union[_call_pb2.CallKind, str]] = ..., poll_id: _Optional[str] = ...) -> None: ...

class CreateEventResponse(_message.Message):
    __slots__ = ("event",)
    EVENT_FIELD_NUMBER: _ClassVar[int]
    event: Event
    def __init__(self, event: _Optional[_Union[Event, _Mapping]] = ...) -> None: ...

class ListEventsRequest(_message.Message):
    __slots__ = ("group_id", "start_after", "start_before", "page_size", "page_token")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    START_AFTER_FIELD_NUMBER: _ClassVar[int]
    START_BEFORE_FIELD_NUMBER: _ClassVar[int]
    PAGE_SIZE_FIELD_NUMBER: _ClassVar[int]
    PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    start_after: _timestamp_pb2.Timestamp
    start_before: _timestamp_pb2.Timestamp
    page_size: int
    page_token: str
    def __init__(self, group_id: _Optional[str] = ..., start_after: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., start_before: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., page_size: _Optional[int] = ..., page_token: _Optional[str] = ...) -> None: ...

class ListEventsResponse(_message.Message):
    __slots__ = ("events", "next_page_token")
    EVENTS_FIELD_NUMBER: _ClassVar[int]
    NEXT_PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    events: _containers.RepeatedCompositeFieldContainer[Event]
    next_page_token: str
    def __init__(self, events: _Optional[_Iterable[_Union[Event, _Mapping]]] = ..., next_page_token: _Optional[str] = ...) -> None: ...

class GetEventRequest(_message.Message):
    __slots__ = ("group_id", "event_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    EVENT_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    event_id: str
    def __init__(self, group_id: _Optional[str] = ..., event_id: _Optional[str] = ...) -> None: ...

class GetEventResponse(_message.Message):
    __slots__ = ("event",)
    EVENT_FIELD_NUMBER: _ClassVar[int]
    event: Event
    def __init__(self, event: _Optional[_Union[Event, _Mapping]] = ...) -> None: ...

class ReminderSchedule(_message.Message):
    __slots__ = ("minutes_before",)
    MINUTES_BEFORE_FIELD_NUMBER: _ClassVar[int]
    minutes_before: _containers.RepeatedScalarFieldContainer[int]
    def __init__(self, minutes_before: _Optional[_Iterable[int]] = ...) -> None: ...

class UpdateEventRequest(_message.Message):
    __slots__ = ("group_id", "event_id", "title", "description", "place", "start_time", "end_time", "time_zone", "start_action", "reminders", "expected_version", "call_kind")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    EVENT_ID_FIELD_NUMBER: _ClassVar[int]
    TITLE_FIELD_NUMBER: _ClassVar[int]
    DESCRIPTION_FIELD_NUMBER: _ClassVar[int]
    PLACE_FIELD_NUMBER: _ClassVar[int]
    START_TIME_FIELD_NUMBER: _ClassVar[int]
    END_TIME_FIELD_NUMBER: _ClassVar[int]
    TIME_ZONE_FIELD_NUMBER: _ClassVar[int]
    START_ACTION_FIELD_NUMBER: _ClassVar[int]
    REMINDERS_FIELD_NUMBER: _ClassVar[int]
    EXPECTED_VERSION_FIELD_NUMBER: _ClassVar[int]
    CALL_KIND_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    event_id: str
    title: str
    description: str
    place: Place
    start_time: _timestamp_pb2.Timestamp
    end_time: _timestamp_pb2.Timestamp
    time_zone: str
    start_action: StartAction
    reminders: ReminderSchedule
    expected_version: int
    call_kind: _call_pb2.CallKind
    def __init__(self, group_id: _Optional[str] = ..., event_id: _Optional[str] = ..., title: _Optional[str] = ..., description: _Optional[str] = ..., place: _Optional[_Union[Place, _Mapping]] = ..., start_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., end_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., time_zone: _Optional[str] = ..., start_action: _Optional[_Union[StartAction, str]] = ..., reminders: _Optional[_Union[ReminderSchedule, _Mapping]] = ..., expected_version: _Optional[int] = ..., call_kind: _Optional[_Union[_call_pb2.CallKind, str]] = ...) -> None: ...

class UpdateEventResponse(_message.Message):
    __slots__ = ("event",)
    EVENT_FIELD_NUMBER: _ClassVar[int]
    event: Event
    def __init__(self, event: _Optional[_Union[Event, _Mapping]] = ...) -> None: ...

class CallOrNotifyRequest(_message.Message):
    __slots__ = ("group_id", "event_id", "action", "call_kind")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    EVENT_ID_FIELD_NUMBER: _ClassVar[int]
    ACTION_FIELD_NUMBER: _ClassVar[int]
    CALL_KIND_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    event_id: str
    action: StartAction
    call_kind: _call_pb2.CallKind
    def __init__(self, group_id: _Optional[str] = ..., event_id: _Optional[str] = ..., action: _Optional[_Union[StartAction, str]] = ..., call_kind: _Optional[_Union[_call_pb2.CallKind, str]] = ...) -> None: ...

class CallOrNotifyResponse(_message.Message):
    __slots__ = ("call_id",)
    CALL_ID_FIELD_NUMBER: _ClassVar[int]
    call_id: str
    def __init__(self, call_id: _Optional[str] = ...) -> None: ...

class CancelEventRequest(_message.Message):
    __slots__ = ("group_id", "event_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    EVENT_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    event_id: str
    def __init__(self, group_id: _Optional[str] = ..., event_id: _Optional[str] = ...) -> None: ...

class CancelEventResponse(_message.Message):
    __slots__ = ("event",)
    EVENT_FIELD_NUMBER: _ClassVar[int]
    event: Event
    def __init__(self, event: _Optional[_Union[Event, _Mapping]] = ...) -> None: ...

class SetRsvpRequest(_message.Message):
    __slots__ = ("group_id", "event_id", "answer")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    EVENT_ID_FIELD_NUMBER: _ClassVar[int]
    ANSWER_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    event_id: str
    answer: RsvpAnswer
    def __init__(self, group_id: _Optional[str] = ..., event_id: _Optional[str] = ..., answer: _Optional[_Union[RsvpAnswer, str]] = ...) -> None: ...

class SetRsvpResponse(_message.Message):
    __slots__ = ("rsvp",)
    RSVP_FIELD_NUMBER: _ClassVar[int]
    rsvp: Rsvp
    def __init__(self, rsvp: _Optional[_Union[Rsvp, _Mapping]] = ...) -> None: ...

class GetCircleDayRequest(_message.Message):
    __slots__ = ("group_id", "event_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    EVENT_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    event_id: str
    def __init__(self, group_id: _Optional[str] = ..., event_id: _Optional[str] = ...) -> None: ...

class GetCircleDayResponse(_message.Message):
    __slots__ = ("day",)
    DAY_FIELD_NUMBER: _ClassVar[int]
    day: CircleDay
    def __init__(self, day: _Optional[_Union[CircleDay, _Mapping]] = ...) -> None: ...

class SetJourneyRequest(_message.Message):
    __slots__ = ("group_id", "event_id", "step")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    EVENT_ID_FIELD_NUMBER: _ClassVar[int]
    STEP_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    event_id: str
    step: JourneyStep
    def __init__(self, group_id: _Optional[str] = ..., event_id: _Optional[str] = ..., step: _Optional[_Union[JourneyStep, str]] = ...) -> None: ...

class SetJourneyResponse(_message.Message):
    __slots__ = ("day",)
    DAY_FIELD_NUMBER: _ClassVar[int]
    day: CircleDay
    def __init__(self, day: _Optional[_Union[CircleDay, _Mapping]] = ...) -> None: ...

class ListRsvpsRequest(_message.Message):
    __slots__ = ("group_id", "event_id", "page_size", "page_token")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    EVENT_ID_FIELD_NUMBER: _ClassVar[int]
    PAGE_SIZE_FIELD_NUMBER: _ClassVar[int]
    PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    event_id: str
    page_size: int
    page_token: str
    def __init__(self, group_id: _Optional[str] = ..., event_id: _Optional[str] = ..., page_size: _Optional[int] = ..., page_token: _Optional[str] = ...) -> None: ...

class ListRsvpsResponse(_message.Message):
    __slots__ = ("rsvps", "next_page_token")
    RSVPS_FIELD_NUMBER: _ClassVar[int]
    NEXT_PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    rsvps: _containers.RepeatedCompositeFieldContainer[Rsvp]
    next_page_token: str
    def __init__(self, rsvps: _Optional[_Iterable[_Union[Rsvp, _Mapping]]] = ..., next_page_token: _Optional[str] = ...) -> None: ...
