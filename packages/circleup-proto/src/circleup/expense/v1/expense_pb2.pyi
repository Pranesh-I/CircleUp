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

class SplitMethod(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    SPLIT_METHOD_UNSPECIFIED: _ClassVar[SplitMethod]
    SPLIT_METHOD_EQUAL: _ClassVar[SplitMethod]
    SPLIT_METHOD_EXACT: _ClassVar[SplitMethod]
    SPLIT_METHOD_PERCENTAGE: _ClassVar[SplitMethod]

class ExpenseStatus(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    EXPENSE_STATUS_UNSPECIFIED: _ClassVar[ExpenseStatus]
    EXPENSE_STATUS_ACTIVE: _ClassVar[ExpenseStatus]
    EXPENSE_STATUS_VOIDED: _ClassVar[ExpenseStatus]

class SettlementStatus(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    SETTLEMENT_STATUS_UNSPECIFIED: _ClassVar[SettlementStatus]
    SETTLEMENT_STATUS_PROPOSED: _ClassVar[SettlementStatus]
    SETTLEMENT_STATUS_CONFIRMED: _ClassVar[SettlementStatus]
    SETTLEMENT_STATUS_REJECTED: _ClassVar[SettlementStatus]
    SETTLEMENT_STATUS_CANCELLED: _ClassVar[SettlementStatus]
SPLIT_METHOD_UNSPECIFIED: SplitMethod
SPLIT_METHOD_EQUAL: SplitMethod
SPLIT_METHOD_EXACT: SplitMethod
SPLIT_METHOD_PERCENTAGE: SplitMethod
EXPENSE_STATUS_UNSPECIFIED: ExpenseStatus
EXPENSE_STATUS_ACTIVE: ExpenseStatus
EXPENSE_STATUS_VOIDED: ExpenseStatus
SETTLEMENT_STATUS_UNSPECIFIED: SettlementStatus
SETTLEMENT_STATUS_PROPOSED: SettlementStatus
SETTLEMENT_STATUS_CONFIRMED: SettlementStatus
SETTLEMENT_STATUS_REJECTED: SettlementStatus
SETTLEMENT_STATUS_CANCELLED: SettlementStatus

class Share(_message.Message):
    __slots__ = ("account_id", "amount_minor", "basis_points")
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    AMOUNT_MINOR_FIELD_NUMBER: _ClassVar[int]
    BASIS_POINTS_FIELD_NUMBER: _ClassVar[int]
    account_id: str
    amount_minor: int
    basis_points: int
    def __init__(self, account_id: _Optional[str] = ..., amount_minor: _Optional[int] = ..., basis_points: _Optional[int] = ...) -> None: ...

class Expense(_message.Message):
    __slots__ = ("expense_id", "group_id", "description", "payer_account_id", "currency_code", "amount_minor", "split_method", "shares", "status", "creator_account_id", "expense_time", "create_time", "version")
    EXPENSE_ID_FIELD_NUMBER: _ClassVar[int]
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    DESCRIPTION_FIELD_NUMBER: _ClassVar[int]
    PAYER_ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    CURRENCY_CODE_FIELD_NUMBER: _ClassVar[int]
    AMOUNT_MINOR_FIELD_NUMBER: _ClassVar[int]
    SPLIT_METHOD_FIELD_NUMBER: _ClassVar[int]
    SHARES_FIELD_NUMBER: _ClassVar[int]
    STATUS_FIELD_NUMBER: _ClassVar[int]
    CREATOR_ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    EXPENSE_TIME_FIELD_NUMBER: _ClassVar[int]
    CREATE_TIME_FIELD_NUMBER: _ClassVar[int]
    VERSION_FIELD_NUMBER: _ClassVar[int]
    expense_id: str
    group_id: str
    description: str
    payer_account_id: str
    currency_code: str
    amount_minor: int
    split_method: SplitMethod
    shares: _containers.RepeatedCompositeFieldContainer[Share]
    status: ExpenseStatus
    creator_account_id: str
    expense_time: _timestamp_pb2.Timestamp
    create_time: _timestamp_pb2.Timestamp
    version: int
    def __init__(self, expense_id: _Optional[str] = ..., group_id: _Optional[str] = ..., description: _Optional[str] = ..., payer_account_id: _Optional[str] = ..., currency_code: _Optional[str] = ..., amount_minor: _Optional[int] = ..., split_method: _Optional[_Union[SplitMethod, str]] = ..., shares: _Optional[_Iterable[_Union[Share, _Mapping]]] = ..., status: _Optional[_Union[ExpenseStatus, str]] = ..., creator_account_id: _Optional[str] = ..., expense_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., create_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., version: _Optional[int] = ...) -> None: ...

class Balance(_message.Message):
    __slots__ = ("account_id", "net_minor")
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    NET_MINOR_FIELD_NUMBER: _ClassVar[int]
    account_id: str
    net_minor: int
    def __init__(self, account_id: _Optional[str] = ..., net_minor: _Optional[int] = ...) -> None: ...

class Debt(_message.Message):
    __slots__ = ("debtor_account_id", "creditor_account_id", "amount_minor")
    DEBTOR_ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    CREDITOR_ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    AMOUNT_MINOR_FIELD_NUMBER: _ClassVar[int]
    debtor_account_id: str
    creditor_account_id: str
    amount_minor: int
    def __init__(self, debtor_account_id: _Optional[str] = ..., creditor_account_id: _Optional[str] = ..., amount_minor: _Optional[int] = ...) -> None: ...

class Settlement(_message.Message):
    __slots__ = ("settlement_id", "group_id", "payer_account_id", "payee_account_id", "currency_code", "amount_minor", "status", "proposer_account_id", "create_time", "decide_time", "counterparty_display_name")
    SETTLEMENT_ID_FIELD_NUMBER: _ClassVar[int]
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    PAYER_ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    PAYEE_ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    CURRENCY_CODE_FIELD_NUMBER: _ClassVar[int]
    AMOUNT_MINOR_FIELD_NUMBER: _ClassVar[int]
    STATUS_FIELD_NUMBER: _ClassVar[int]
    PROPOSER_ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    CREATE_TIME_FIELD_NUMBER: _ClassVar[int]
    DECIDE_TIME_FIELD_NUMBER: _ClassVar[int]
    COUNTERPARTY_DISPLAY_NAME_FIELD_NUMBER: _ClassVar[int]
    settlement_id: str
    group_id: str
    payer_account_id: str
    payee_account_id: str
    currency_code: str
    amount_minor: int
    status: SettlementStatus
    proposer_account_id: str
    create_time: _timestamp_pb2.Timestamp
    decide_time: _timestamp_pb2.Timestamp
    counterparty_display_name: str
    def __init__(self, settlement_id: _Optional[str] = ..., group_id: _Optional[str] = ..., payer_account_id: _Optional[str] = ..., payee_account_id: _Optional[str] = ..., currency_code: _Optional[str] = ..., amount_minor: _Optional[int] = ..., status: _Optional[_Union[SettlementStatus, str]] = ..., proposer_account_id: _Optional[str] = ..., create_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., decide_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., counterparty_display_name: _Optional[str] = ...) -> None: ...

class Obligation(_message.Message):
    __slots__ = ("group_id", "currency_code", "counterparty_account_id", "net_minor", "counterparty_display_name", "next_reminder_time")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    CURRENCY_CODE_FIELD_NUMBER: _ClassVar[int]
    COUNTERPARTY_ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    NET_MINOR_FIELD_NUMBER: _ClassVar[int]
    COUNTERPARTY_DISPLAY_NAME_FIELD_NUMBER: _ClassVar[int]
    NEXT_REMINDER_TIME_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    currency_code: str
    counterparty_account_id: str
    net_minor: int
    counterparty_display_name: str
    next_reminder_time: _timestamp_pb2.Timestamp
    def __init__(self, group_id: _Optional[str] = ..., currency_code: _Optional[str] = ..., counterparty_account_id: _Optional[str] = ..., net_minor: _Optional[int] = ..., counterparty_display_name: _Optional[str] = ..., next_reminder_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class CreateExpenseRequest(_message.Message):
    __slots__ = ("group_id", "description", "payer_account_id", "currency_code", "amount_minor", "split_method", "shares", "expense_time")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    DESCRIPTION_FIELD_NUMBER: _ClassVar[int]
    PAYER_ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    CURRENCY_CODE_FIELD_NUMBER: _ClassVar[int]
    AMOUNT_MINOR_FIELD_NUMBER: _ClassVar[int]
    SPLIT_METHOD_FIELD_NUMBER: _ClassVar[int]
    SHARES_FIELD_NUMBER: _ClassVar[int]
    EXPENSE_TIME_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    description: str
    payer_account_id: str
    currency_code: str
    amount_minor: int
    split_method: SplitMethod
    shares: _containers.RepeatedCompositeFieldContainer[Share]
    expense_time: _timestamp_pb2.Timestamp
    def __init__(self, group_id: _Optional[str] = ..., description: _Optional[str] = ..., payer_account_id: _Optional[str] = ..., currency_code: _Optional[str] = ..., amount_minor: _Optional[int] = ..., split_method: _Optional[_Union[SplitMethod, str]] = ..., shares: _Optional[_Iterable[_Union[Share, _Mapping]]] = ..., expense_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class CreateExpenseResponse(_message.Message):
    __slots__ = ("expense",)
    EXPENSE_FIELD_NUMBER: _ClassVar[int]
    expense: Expense
    def __init__(self, expense: _Optional[_Union[Expense, _Mapping]] = ...) -> None: ...

class ListExpensesRequest(_message.Message):
    __slots__ = ("group_id", "page_size", "page_token", "expense_after", "expense_before")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    PAGE_SIZE_FIELD_NUMBER: _ClassVar[int]
    PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    EXPENSE_AFTER_FIELD_NUMBER: _ClassVar[int]
    EXPENSE_BEFORE_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    page_size: int
    page_token: str
    expense_after: _timestamp_pb2.Timestamp
    expense_before: _timestamp_pb2.Timestamp
    def __init__(self, group_id: _Optional[str] = ..., page_size: _Optional[int] = ..., page_token: _Optional[str] = ..., expense_after: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., expense_before: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class ListExpensesResponse(_message.Message):
    __slots__ = ("expenses", "next_page_token")
    EXPENSES_FIELD_NUMBER: _ClassVar[int]
    NEXT_PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    expenses: _containers.RepeatedCompositeFieldContainer[Expense]
    next_page_token: str
    def __init__(self, expenses: _Optional[_Iterable[_Union[Expense, _Mapping]]] = ..., next_page_token: _Optional[str] = ...) -> None: ...

class GetExpenseRequest(_message.Message):
    __slots__ = ("group_id", "expense_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    EXPENSE_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    expense_id: str
    def __init__(self, group_id: _Optional[str] = ..., expense_id: _Optional[str] = ...) -> None: ...

class GetExpenseResponse(_message.Message):
    __slots__ = ("expense",)
    EXPENSE_FIELD_NUMBER: _ClassVar[int]
    expense: Expense
    def __init__(self, expense: _Optional[_Union[Expense, _Mapping]] = ...) -> None: ...

class UpdateExpenseRequest(_message.Message):
    __slots__ = ("group_id", "expense_id", "description", "payer_account_id", "amount_minor", "split_method", "shares", "expense_time", "expected_version")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    EXPENSE_ID_FIELD_NUMBER: _ClassVar[int]
    DESCRIPTION_FIELD_NUMBER: _ClassVar[int]
    PAYER_ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    AMOUNT_MINOR_FIELD_NUMBER: _ClassVar[int]
    SPLIT_METHOD_FIELD_NUMBER: _ClassVar[int]
    SHARES_FIELD_NUMBER: _ClassVar[int]
    EXPENSE_TIME_FIELD_NUMBER: _ClassVar[int]
    EXPECTED_VERSION_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    expense_id: str
    description: str
    payer_account_id: str
    amount_minor: int
    split_method: SplitMethod
    shares: _containers.RepeatedCompositeFieldContainer[Share]
    expense_time: _timestamp_pb2.Timestamp
    expected_version: int
    def __init__(self, group_id: _Optional[str] = ..., expense_id: _Optional[str] = ..., description: _Optional[str] = ..., payer_account_id: _Optional[str] = ..., amount_minor: _Optional[int] = ..., split_method: _Optional[_Union[SplitMethod, str]] = ..., shares: _Optional[_Iterable[_Union[Share, _Mapping]]] = ..., expense_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., expected_version: _Optional[int] = ...) -> None: ...

class UpdateExpenseResponse(_message.Message):
    __slots__ = ("expense",)
    EXPENSE_FIELD_NUMBER: _ClassVar[int]
    expense: Expense
    def __init__(self, expense: _Optional[_Union[Expense, _Mapping]] = ...) -> None: ...

class VoidExpenseRequest(_message.Message):
    __slots__ = ("group_id", "expense_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    EXPENSE_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    expense_id: str
    def __init__(self, group_id: _Optional[str] = ..., expense_id: _Optional[str] = ...) -> None: ...

class VoidExpenseResponse(_message.Message):
    __slots__ = ("expense",)
    EXPENSE_FIELD_NUMBER: _ClassVar[int]
    expense: Expense
    def __init__(self, expense: _Optional[_Union[Expense, _Mapping]] = ...) -> None: ...

class GetBalancesRequest(_message.Message):
    __slots__ = ("group_id",)
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    def __init__(self, group_id: _Optional[str] = ...) -> None: ...

class GetBalancesResponse(_message.Message):
    __slots__ = ("currency_code", "balances")
    CURRENCY_CODE_FIELD_NUMBER: _ClassVar[int]
    BALANCES_FIELD_NUMBER: _ClassVar[int]
    currency_code: str
    balances: _containers.RepeatedCompositeFieldContainer[Balance]
    def __init__(self, currency_code: _Optional[str] = ..., balances: _Optional[_Iterable[_Union[Balance, _Mapping]]] = ...) -> None: ...

class GetSimplifiedDebtsRequest(_message.Message):
    __slots__ = ("group_id",)
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    def __init__(self, group_id: _Optional[str] = ...) -> None: ...

class GetSimplifiedDebtsResponse(_message.Message):
    __slots__ = ("currency_code", "debts")
    CURRENCY_CODE_FIELD_NUMBER: _ClassVar[int]
    DEBTS_FIELD_NUMBER: _ClassVar[int]
    currency_code: str
    debts: _containers.RepeatedCompositeFieldContainer[Debt]
    def __init__(self, currency_code: _Optional[str] = ..., debts: _Optional[_Iterable[_Union[Debt, _Mapping]]] = ...) -> None: ...

class ProposeSettlementRequest(_message.Message):
    __slots__ = ("group_id", "payer_account_id", "payee_account_id", "amount_minor")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    PAYER_ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    PAYEE_ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    AMOUNT_MINOR_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    payer_account_id: str
    payee_account_id: str
    amount_minor: int
    def __init__(self, group_id: _Optional[str] = ..., payer_account_id: _Optional[str] = ..., payee_account_id: _Optional[str] = ..., amount_minor: _Optional[int] = ...) -> None: ...

class ProposeSettlementResponse(_message.Message):
    __slots__ = ("settlement",)
    SETTLEMENT_FIELD_NUMBER: _ClassVar[int]
    settlement: Settlement
    def __init__(self, settlement: _Optional[_Union[Settlement, _Mapping]] = ...) -> None: ...

class ListSettlementsRequest(_message.Message):
    __slots__ = ("group_id", "status", "page_size", "page_token")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    STATUS_FIELD_NUMBER: _ClassVar[int]
    PAGE_SIZE_FIELD_NUMBER: _ClassVar[int]
    PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    status: SettlementStatus
    page_size: int
    page_token: str
    def __init__(self, group_id: _Optional[str] = ..., status: _Optional[_Union[SettlementStatus, str]] = ..., page_size: _Optional[int] = ..., page_token: _Optional[str] = ...) -> None: ...

class ListSettlementsResponse(_message.Message):
    __slots__ = ("settlements", "next_page_token")
    SETTLEMENTS_FIELD_NUMBER: _ClassVar[int]
    NEXT_PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    settlements: _containers.RepeatedCompositeFieldContainer[Settlement]
    next_page_token: str
    def __init__(self, settlements: _Optional[_Iterable[_Union[Settlement, _Mapping]]] = ..., next_page_token: _Optional[str] = ...) -> None: ...

class ConfirmSettlementRequest(_message.Message):
    __slots__ = ("group_id", "settlement_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    SETTLEMENT_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    settlement_id: str
    def __init__(self, group_id: _Optional[str] = ..., settlement_id: _Optional[str] = ...) -> None: ...

class ConfirmSettlementResponse(_message.Message):
    __slots__ = ("settlement",)
    SETTLEMENT_FIELD_NUMBER: _ClassVar[int]
    settlement: Settlement
    def __init__(self, settlement: _Optional[_Union[Settlement, _Mapping]] = ...) -> None: ...

class RejectSettlementRequest(_message.Message):
    __slots__ = ("group_id", "settlement_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    SETTLEMENT_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    settlement_id: str
    def __init__(self, group_id: _Optional[str] = ..., settlement_id: _Optional[str] = ...) -> None: ...

class RejectSettlementResponse(_message.Message):
    __slots__ = ("settlement",)
    SETTLEMENT_FIELD_NUMBER: _ClassVar[int]
    settlement: Settlement
    def __init__(self, settlement: _Optional[_Union[Settlement, _Mapping]] = ...) -> None: ...

class CancelSettlementRequest(_message.Message):
    __slots__ = ("group_id", "settlement_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    SETTLEMENT_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    settlement_id: str
    def __init__(self, group_id: _Optional[str] = ..., settlement_id: _Optional[str] = ...) -> None: ...

class CancelSettlementResponse(_message.Message):
    __slots__ = ("settlement",)
    SETTLEMENT_FIELD_NUMBER: _ClassVar[int]
    settlement: Settlement
    def __init__(self, settlement: _Optional[_Union[Settlement, _Mapping]] = ...) -> None: ...

class GetMyObligationsRequest(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class GetMyObligationsResponse(_message.Message):
    __slots__ = ("obligations",)
    OBLIGATIONS_FIELD_NUMBER: _ClassVar[int]
    obligations: _containers.RepeatedCompositeFieldContainer[Obligation]
    def __init__(self, obligations: _Optional[_Iterable[_Union[Obligation, _Mapping]]] = ...) -> None: ...

class RemindDebtorRequest(_message.Message):
    __slots__ = ("group_id", "debtor_account_id")
    GROUP_ID_FIELD_NUMBER: _ClassVar[int]
    DEBTOR_ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    group_id: str
    debtor_account_id: str
    def __init__(self, group_id: _Optional[str] = ..., debtor_account_id: _Optional[str] = ...) -> None: ...

class RemindDebtorResponse(_message.Message):
    __slots__ = ("next_reminder_time",)
    NEXT_REMINDER_TIME_FIELD_NUMBER: _ClassVar[int]
    next_reminder_time: _timestamp_pb2.Timestamp
    def __init__(self, next_reminder_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...
