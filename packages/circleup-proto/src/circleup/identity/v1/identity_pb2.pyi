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

class AccountStatus(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    ACCOUNT_STATUS_UNSPECIFIED: _ClassVar[AccountStatus]
    ACCOUNT_STATUS_ACTIVE: _ClassVar[AccountStatus]
    ACCOUNT_STATUS_SUSPENDED: _ClassVar[AccountStatus]
    ACCOUNT_STATUS_DELETED: _ClassVar[AccountStatus]

class ContactKind(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    CONTACT_KIND_UNSPECIFIED: _ClassVar[ContactKind]
    CONTACT_KIND_EMAIL: _ClassVar[ContactKind]
    CONTACT_KIND_PHONE: _ClassVar[ContactKind]

class OrganizationRole(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    ORGANIZATION_ROLE_UNSPECIFIED: _ClassVar[OrganizationRole]
    ORGANIZATION_ROLE_MEMBER: _ClassVar[OrganizationRole]
    ORGANIZATION_ROLE_ADMIN: _ClassVar[OrganizationRole]

class OrganizationInvitationStatus(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    ORGANIZATION_INVITATION_STATUS_UNSPECIFIED: _ClassVar[OrganizationInvitationStatus]
    ORGANIZATION_INVITATION_STATUS_PENDING: _ClassVar[OrganizationInvitationStatus]
    ORGANIZATION_INVITATION_STATUS_ACCEPTED: _ClassVar[OrganizationInvitationStatus]
    ORGANIZATION_INVITATION_STATUS_DECLINED: _ClassVar[OrganizationInvitationStatus]
    ORGANIZATION_INVITATION_STATUS_REVOKED: _ClassVar[OrganizationInvitationStatus]
    ORGANIZATION_INVITATION_STATUS_EXPIRED: _ClassVar[OrganizationInvitationStatus]

class PlatformRole(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    PLATFORM_ROLE_UNSPECIFIED: _ClassVar[PlatformRole]
    PLATFORM_ROLE_NONE: _ClassVar[PlatformRole]
    PLATFORM_ROLE_ADMIN: _ClassVar[PlatformRole]

class AgeAssurance(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    AGE_ASSURANCE_UNSPECIFIED: _ClassVar[AgeAssurance]
    AGE_ASSURANCE_SELF_DECLARED: _ClassVar[AgeAssurance]
ACCOUNT_STATUS_UNSPECIFIED: AccountStatus
ACCOUNT_STATUS_ACTIVE: AccountStatus
ACCOUNT_STATUS_SUSPENDED: AccountStatus
ACCOUNT_STATUS_DELETED: AccountStatus
CONTACT_KIND_UNSPECIFIED: ContactKind
CONTACT_KIND_EMAIL: ContactKind
CONTACT_KIND_PHONE: ContactKind
ORGANIZATION_ROLE_UNSPECIFIED: OrganizationRole
ORGANIZATION_ROLE_MEMBER: OrganizationRole
ORGANIZATION_ROLE_ADMIN: OrganizationRole
ORGANIZATION_INVITATION_STATUS_UNSPECIFIED: OrganizationInvitationStatus
ORGANIZATION_INVITATION_STATUS_PENDING: OrganizationInvitationStatus
ORGANIZATION_INVITATION_STATUS_ACCEPTED: OrganizationInvitationStatus
ORGANIZATION_INVITATION_STATUS_DECLINED: OrganizationInvitationStatus
ORGANIZATION_INVITATION_STATUS_REVOKED: OrganizationInvitationStatus
ORGANIZATION_INVITATION_STATUS_EXPIRED: OrganizationInvitationStatus
PLATFORM_ROLE_UNSPECIFIED: PlatformRole
PLATFORM_ROLE_NONE: PlatformRole
PLATFORM_ROLE_ADMIN: PlatformRole
AGE_ASSURANCE_UNSPECIFIED: AgeAssurance
AGE_ASSURANCE_SELF_DECLARED: AgeAssurance

class OrganizationMembership(_message.Message):
    __slots__ = ("organization_id", "role", "region")
    ORGANIZATION_ID_FIELD_NUMBER: _ClassVar[int]
    ROLE_FIELD_NUMBER: _ClassVar[int]
    REGION_FIELD_NUMBER: _ClassVar[int]
    organization_id: str
    role: OrganizationRole
    region: str
    def __init__(self, organization_id: _Optional[str] = ..., role: _Optional[_Union[OrganizationRole, str]] = ..., region: _Optional[str] = ...) -> None: ...

class Principal(_message.Message):
    __slots__ = ("subject", "account_id", "status", "platform_role", "organizations")
    SUBJECT_FIELD_NUMBER: _ClassVar[int]
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    STATUS_FIELD_NUMBER: _ClassVar[int]
    PLATFORM_ROLE_FIELD_NUMBER: _ClassVar[int]
    ORGANIZATIONS_FIELD_NUMBER: _ClassVar[int]
    subject: str
    account_id: str
    status: AccountStatus
    platform_role: PlatformRole
    organizations: _containers.RepeatedCompositeFieldContainer[OrganizationMembership]
    def __init__(self, subject: _Optional[str] = ..., account_id: _Optional[str] = ..., status: _Optional[_Union[AccountStatus, str]] = ..., platform_role: _Optional[_Union[PlatformRole, str]] = ..., organizations: _Optional[_Iterable[_Union[OrganizationMembership, _Mapping]]] = ...) -> None: ...

class ResolvePrincipalRequest(_message.Message):
    __slots__ = ("access_token",)
    ACCESS_TOKEN_FIELD_NUMBER: _ClassVar[int]
    access_token: str
    def __init__(self, access_token: _Optional[str] = ...) -> None: ...

class ResolvePrincipalResponse(_message.Message):
    __slots__ = ("principal", "signed_principal")
    PRINCIPAL_FIELD_NUMBER: _ClassVar[int]
    SIGNED_PRINCIPAL_FIELD_NUMBER: _ClassVar[int]
    principal: Principal
    signed_principal: str
    def __init__(self, principal: _Optional[_Union[Principal, _Mapping]] = ..., signed_principal: _Optional[str] = ...) -> None: ...

class CheckEligibilityRequest(_message.Message):
    __slots__ = ("account_id", "minimum_age", "maximum_age")
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    MINIMUM_AGE_FIELD_NUMBER: _ClassVar[int]
    MAXIMUM_AGE_FIELD_NUMBER: _ClassVar[int]
    account_id: str
    minimum_age: int
    maximum_age: int
    def __init__(self, account_id: _Optional[str] = ..., minimum_age: _Optional[int] = ..., maximum_age: _Optional[int] = ...) -> None: ...

class CheckEligibilityResponse(_message.Message):
    __slots__ = ("age_eligible", "contact_verified", "status", "age_assurance", "organizations", "platform_role", "region", "sessions_valid_after")
    AGE_ELIGIBLE_FIELD_NUMBER: _ClassVar[int]
    CONTACT_VERIFIED_FIELD_NUMBER: _ClassVar[int]
    STATUS_FIELD_NUMBER: _ClassVar[int]
    AGE_ASSURANCE_FIELD_NUMBER: _ClassVar[int]
    ORGANIZATIONS_FIELD_NUMBER: _ClassVar[int]
    PLATFORM_ROLE_FIELD_NUMBER: _ClassVar[int]
    REGION_FIELD_NUMBER: _ClassVar[int]
    SESSIONS_VALID_AFTER_FIELD_NUMBER: _ClassVar[int]
    age_eligible: bool
    contact_verified: bool
    status: AccountStatus
    age_assurance: AgeAssurance
    organizations: _containers.RepeatedCompositeFieldContainer[OrganizationMembership]
    platform_role: PlatformRole
    region: str
    sessions_valid_after: _timestamp_pb2.Timestamp
    def __init__(self, age_eligible: _Optional[bool] = ..., contact_verified: _Optional[bool] = ..., status: _Optional[_Union[AccountStatus, str]] = ..., age_assurance: _Optional[_Union[AgeAssurance, str]] = ..., organizations: _Optional[_Iterable[_Union[OrganizationMembership, _Mapping]]] = ..., platform_role: _Optional[_Union[PlatformRole, str]] = ..., region: _Optional[str] = ..., sessions_valid_after: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class CheckEligibilityBatchRequest(_message.Message):
    __slots__ = ("checks",)
    CHECKS_FIELD_NUMBER: _ClassVar[int]
    checks: _containers.RepeatedCompositeFieldContainer[CheckEligibilityRequest]
    def __init__(self, checks: _Optional[_Iterable[_Union[CheckEligibilityRequest, _Mapping]]] = ...) -> None: ...

class CheckEligibilityBatchResponse(_message.Message):
    __slots__ = ("results",)
    RESULTS_FIELD_NUMBER: _ClassVar[int]
    results: _containers.RepeatedCompositeFieldContainer[CheckEligibilityResponse]
    def __init__(self, results: _Optional[_Iterable[_Union[CheckEligibilityResponse, _Mapping]]] = ...) -> None: ...

class GetProfilesForServiceRequest(_message.Message):
    __slots__ = ("account_ids",)
    ACCOUNT_IDS_FIELD_NUMBER: _ClassVar[int]
    account_ids: _containers.RepeatedScalarFieldContainer[str]
    def __init__(self, account_ids: _Optional[_Iterable[str]] = ...) -> None: ...

class GetProfilesForServiceResponse(_message.Message):
    __slots__ = ("profiles",)
    PROFILES_FIELD_NUMBER: _ClassVar[int]
    profiles: _containers.RepeatedCompositeFieldContainer[Profile]
    def __init__(self, profiles: _Optional[_Iterable[_Union[Profile, _Mapping]]] = ...) -> None: ...

class GetDeliveryContactsRequest(_message.Message):
    __slots__ = ("account_ids",)
    ACCOUNT_IDS_FIELD_NUMBER: _ClassVar[int]
    account_ids: _containers.RepeatedScalarFieldContainer[str]
    def __init__(self, account_ids: _Optional[_Iterable[str]] = ...) -> None: ...

class DeliveryContact(_message.Message):
    __slots__ = ("account_id", "kind", "address")
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    KIND_FIELD_NUMBER: _ClassVar[int]
    ADDRESS_FIELD_NUMBER: _ClassVar[int]
    account_id: str
    kind: ContactKind
    address: str
    def __init__(self, account_id: _Optional[str] = ..., kind: _Optional[_Union[ContactKind, str]] = ..., address: _Optional[str] = ...) -> None: ...

class GetDeliveryContactsResponse(_message.Message):
    __slots__ = ("contacts",)
    CONTACTS_FIELD_NUMBER: _ClassVar[int]
    contacts: _containers.RepeatedCompositeFieldContainer[DeliveryContact]
    def __init__(self, contacts: _Optional[_Iterable[_Union[DeliveryContact, _Mapping]]] = ...) -> None: ...

class GetContactReferenceRequest(_message.Message):
    __slots__ = ("kind", "address")
    KIND_FIELD_NUMBER: _ClassVar[int]
    ADDRESS_FIELD_NUMBER: _ClassVar[int]
    kind: ContactKind
    address: str
    def __init__(self, kind: _Optional[_Union[ContactKind, str]] = ..., address: _Optional[str] = ...) -> None: ...

class GetContactReferenceResponse(_message.Message):
    __slots__ = ("reference",)
    REFERENCE_FIELD_NUMBER: _ClassVar[int]
    reference: bytes
    def __init__(self, reference: _Optional[bytes] = ...) -> None: ...

class GetMyContactReferencesRequest(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class GetMyContactReferencesResponse(_message.Message):
    __slots__ = ("references",)
    REFERENCES_FIELD_NUMBER: _ClassVar[int]
    references: _containers.RepeatedScalarFieldContainer[bytes]
    def __init__(self, references: _Optional[_Iterable[bytes]] = ...) -> None: ...

class Contact(_message.Message):
    __slots__ = ("contact_id", "kind", "address", "verified")
    CONTACT_ID_FIELD_NUMBER: _ClassVar[int]
    KIND_FIELD_NUMBER: _ClassVar[int]
    ADDRESS_FIELD_NUMBER: _ClassVar[int]
    VERIFIED_FIELD_NUMBER: _ClassVar[int]
    contact_id: str
    kind: ContactKind
    address: str
    verified: bool
    def __init__(self, contact_id: _Optional[str] = ..., kind: _Optional[_Union[ContactKind, str]] = ..., address: _Optional[str] = ..., verified: _Optional[bool] = ...) -> None: ...

class Account(_message.Message):
    __slots__ = ("account_id", "display_name", "avatar_url", "status", "platform_role", "age_assurance", "contacts", "organizations", "create_time")
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    DISPLAY_NAME_FIELD_NUMBER: _ClassVar[int]
    AVATAR_URL_FIELD_NUMBER: _ClassVar[int]
    STATUS_FIELD_NUMBER: _ClassVar[int]
    PLATFORM_ROLE_FIELD_NUMBER: _ClassVar[int]
    AGE_ASSURANCE_FIELD_NUMBER: _ClassVar[int]
    CONTACTS_FIELD_NUMBER: _ClassVar[int]
    ORGANIZATIONS_FIELD_NUMBER: _ClassVar[int]
    CREATE_TIME_FIELD_NUMBER: _ClassVar[int]
    account_id: str
    display_name: str
    avatar_url: str
    status: AccountStatus
    platform_role: PlatformRole
    age_assurance: AgeAssurance
    contacts: _containers.RepeatedCompositeFieldContainer[Contact]
    organizations: _containers.RepeatedCompositeFieldContainer[OrganizationMembership]
    create_time: _timestamp_pb2.Timestamp
    def __init__(self, account_id: _Optional[str] = ..., display_name: _Optional[str] = ..., avatar_url: _Optional[str] = ..., status: _Optional[_Union[AccountStatus, str]] = ..., platform_role: _Optional[_Union[PlatformRole, str]] = ..., age_assurance: _Optional[_Union[AgeAssurance, str]] = ..., contacts: _Optional[_Iterable[_Union[Contact, _Mapping]]] = ..., organizations: _Optional[_Iterable[_Union[OrganizationMembership, _Mapping]]] = ..., create_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class Profile(_message.Message):
    __slots__ = ("account_id", "display_name", "avatar_url")
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    DISPLAY_NAME_FIELD_NUMBER: _ClassVar[int]
    AVATAR_URL_FIELD_NUMBER: _ClassVar[int]
    account_id: str
    display_name: str
    avatar_url: str
    def __init__(self, account_id: _Optional[str] = ..., display_name: _Optional[str] = ..., avatar_url: _Optional[str] = ...) -> None: ...

class Organization(_message.Message):
    __slots__ = ("organization_id", "name", "region", "member_count", "create_time")
    ORGANIZATION_ID_FIELD_NUMBER: _ClassVar[int]
    NAME_FIELD_NUMBER: _ClassVar[int]
    REGION_FIELD_NUMBER: _ClassVar[int]
    MEMBER_COUNT_FIELD_NUMBER: _ClassVar[int]
    CREATE_TIME_FIELD_NUMBER: _ClassVar[int]
    organization_id: str
    name: str
    region: str
    member_count: int
    create_time: _timestamp_pb2.Timestamp
    def __init__(self, organization_id: _Optional[str] = ..., name: _Optional[str] = ..., region: _Optional[str] = ..., member_count: _Optional[int] = ..., create_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class OrganizationMember(_message.Message):
    __slots__ = ("profile", "role", "join_time")
    PROFILE_FIELD_NUMBER: _ClassVar[int]
    ROLE_FIELD_NUMBER: _ClassVar[int]
    JOIN_TIME_FIELD_NUMBER: _ClassVar[int]
    profile: Profile
    role: OrganizationRole
    join_time: _timestamp_pb2.Timestamp
    def __init__(self, profile: _Optional[_Union[Profile, _Mapping]] = ..., role: _Optional[_Union[OrganizationRole, str]] = ..., join_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class RegisterAccountRequest(_message.Message):
    __slots__ = ("display_name", "date_of_birth", "organization_invitation_token")
    DISPLAY_NAME_FIELD_NUMBER: _ClassVar[int]
    DATE_OF_BIRTH_FIELD_NUMBER: _ClassVar[int]
    ORGANIZATION_INVITATION_TOKEN_FIELD_NUMBER: _ClassVar[int]
    display_name: str
    date_of_birth: str
    organization_invitation_token: str
    def __init__(self, display_name: _Optional[str] = ..., date_of_birth: _Optional[str] = ..., organization_invitation_token: _Optional[str] = ...) -> None: ...

class RegisterAccountResponse(_message.Message):
    __slots__ = ("account",)
    ACCOUNT_FIELD_NUMBER: _ClassVar[int]
    account: Account
    def __init__(self, account: _Optional[_Union[Account, _Mapping]] = ...) -> None: ...

class GetMyAccountRequest(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class GetMyAccountResponse(_message.Message):
    __slots__ = ("account",)
    ACCOUNT_FIELD_NUMBER: _ClassVar[int]
    account: Account
    def __init__(self, account: _Optional[_Union[Account, _Mapping]] = ...) -> None: ...

class UpdateMyProfileRequest(_message.Message):
    __slots__ = ("display_name", "avatar_url")
    DISPLAY_NAME_FIELD_NUMBER: _ClassVar[int]
    AVATAR_URL_FIELD_NUMBER: _ClassVar[int]
    display_name: str
    avatar_url: str
    def __init__(self, display_name: _Optional[str] = ..., avatar_url: _Optional[str] = ...) -> None: ...

class UpdateMyProfileResponse(_message.Message):
    __slots__ = ("account",)
    ACCOUNT_FIELD_NUMBER: _ClassVar[int]
    account: Account
    def __init__(self, account: _Optional[_Union[Account, _Mapping]] = ...) -> None: ...

class DeleteMyAccountRequest(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class DeleteMyAccountResponse(_message.Message):
    __slots__ = ("deletion_due_time",)
    DELETION_DUE_TIME_FIELD_NUMBER: _ClassVar[int]
    deletion_due_time: _timestamp_pb2.Timestamp
    def __init__(self, deletion_due_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class RevokeMySessionsRequest(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class RevokeMySessionsResponse(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class StartContactVerificationRequest(_message.Message):
    __slots__ = ("kind", "address")
    KIND_FIELD_NUMBER: _ClassVar[int]
    ADDRESS_FIELD_NUMBER: _ClassVar[int]
    kind: ContactKind
    address: str
    def __init__(self, kind: _Optional[_Union[ContactKind, str]] = ..., address: _Optional[str] = ...) -> None: ...

class StartContactVerificationResponse(_message.Message):
    __slots__ = ("contact", "code_expire_time")
    CONTACT_FIELD_NUMBER: _ClassVar[int]
    CODE_EXPIRE_TIME_FIELD_NUMBER: _ClassVar[int]
    contact: Contact
    code_expire_time: _timestamp_pb2.Timestamp
    def __init__(self, contact: _Optional[_Union[Contact, _Mapping]] = ..., code_expire_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class ConfirmContactVerificationRequest(_message.Message):
    __slots__ = ("contact_id", "code")
    CONTACT_ID_FIELD_NUMBER: _ClassVar[int]
    CODE_FIELD_NUMBER: _ClassVar[int]
    contact_id: str
    code: str
    def __init__(self, contact_id: _Optional[str] = ..., code: _Optional[str] = ...) -> None: ...

class ConfirmContactVerificationResponse(_message.Message):
    __slots__ = ("contact",)
    CONTACT_FIELD_NUMBER: _ClassVar[int]
    contact: Contact
    def __init__(self, contact: _Optional[_Union[Contact, _Mapping]] = ...) -> None: ...

class BatchGetProfilesRequest(_message.Message):
    __slots__ = ("account_ids",)
    ACCOUNT_IDS_FIELD_NUMBER: _ClassVar[int]
    account_ids: _containers.RepeatedScalarFieldContainer[str]
    def __init__(self, account_ids: _Optional[_Iterable[str]] = ...) -> None: ...

class BatchGetProfilesResponse(_message.Message):
    __slots__ = ("profiles",)
    PROFILES_FIELD_NUMBER: _ClassVar[int]
    profiles: _containers.RepeatedCompositeFieldContainer[Profile]
    def __init__(self, profiles: _Optional[_Iterable[_Union[Profile, _Mapping]]] = ...) -> None: ...

class CreateOrganizationRequest(_message.Message):
    __slots__ = ("name", "region")
    NAME_FIELD_NUMBER: _ClassVar[int]
    REGION_FIELD_NUMBER: _ClassVar[int]
    name: str
    region: str
    def __init__(self, name: _Optional[str] = ..., region: _Optional[str] = ...) -> None: ...

class CreateOrganizationResponse(_message.Message):
    __slots__ = ("organization",)
    ORGANIZATION_FIELD_NUMBER: _ClassVar[int]
    organization: Organization
    def __init__(self, organization: _Optional[_Union[Organization, _Mapping]] = ...) -> None: ...

class ListOrganizationsRequest(_message.Message):
    __slots__ = ("page_size", "page_token")
    PAGE_SIZE_FIELD_NUMBER: _ClassVar[int]
    PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    page_size: int
    page_token: str
    def __init__(self, page_size: _Optional[int] = ..., page_token: _Optional[str] = ...) -> None: ...

class ListOrganizationsResponse(_message.Message):
    __slots__ = ("organizations", "next_page_token")
    ORGANIZATIONS_FIELD_NUMBER: _ClassVar[int]
    NEXT_PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    organizations: _containers.RepeatedCompositeFieldContainer[Organization]
    next_page_token: str
    def __init__(self, organizations: _Optional[_Iterable[_Union[Organization, _Mapping]]] = ..., next_page_token: _Optional[str] = ...) -> None: ...

class GetOrganizationRequest(_message.Message):
    __slots__ = ("organization_id",)
    ORGANIZATION_ID_FIELD_NUMBER: _ClassVar[int]
    organization_id: str
    def __init__(self, organization_id: _Optional[str] = ...) -> None: ...

class GetOrganizationResponse(_message.Message):
    __slots__ = ("organization",)
    ORGANIZATION_FIELD_NUMBER: _ClassVar[int]
    organization: Organization
    def __init__(self, organization: _Optional[_Union[Organization, _Mapping]] = ...) -> None: ...

class UpdateOrganizationRequest(_message.Message):
    __slots__ = ("organization_id", "name")
    ORGANIZATION_ID_FIELD_NUMBER: _ClassVar[int]
    NAME_FIELD_NUMBER: _ClassVar[int]
    organization_id: str
    name: str
    def __init__(self, organization_id: _Optional[str] = ..., name: _Optional[str] = ...) -> None: ...

class UpdateOrganizationResponse(_message.Message):
    __slots__ = ("organization",)
    ORGANIZATION_FIELD_NUMBER: _ClassVar[int]
    organization: Organization
    def __init__(self, organization: _Optional[_Union[Organization, _Mapping]] = ...) -> None: ...

class ListOrganizationMembersRequest(_message.Message):
    __slots__ = ("organization_id", "page_size", "page_token")
    ORGANIZATION_ID_FIELD_NUMBER: _ClassVar[int]
    PAGE_SIZE_FIELD_NUMBER: _ClassVar[int]
    PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    organization_id: str
    page_size: int
    page_token: str
    def __init__(self, organization_id: _Optional[str] = ..., page_size: _Optional[int] = ..., page_token: _Optional[str] = ...) -> None: ...

class ListOrganizationMembersResponse(_message.Message):
    __slots__ = ("members", "next_page_token")
    MEMBERS_FIELD_NUMBER: _ClassVar[int]
    NEXT_PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    members: _containers.RepeatedCompositeFieldContainer[OrganizationMember]
    next_page_token: str
    def __init__(self, members: _Optional[_Iterable[_Union[OrganizationMember, _Mapping]]] = ..., next_page_token: _Optional[str] = ...) -> None: ...

class SetOrganizationMemberRoleRequest(_message.Message):
    __slots__ = ("organization_id", "account_id", "role", "reason")
    ORGANIZATION_ID_FIELD_NUMBER: _ClassVar[int]
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    ROLE_FIELD_NUMBER: _ClassVar[int]
    REASON_FIELD_NUMBER: _ClassVar[int]
    organization_id: str
    account_id: str
    role: OrganizationRole
    reason: str
    def __init__(self, organization_id: _Optional[str] = ..., account_id: _Optional[str] = ..., role: _Optional[_Union[OrganizationRole, str]] = ..., reason: _Optional[str] = ...) -> None: ...

class SetOrganizationMemberRoleResponse(_message.Message):
    __slots__ = ("member",)
    MEMBER_FIELD_NUMBER: _ClassVar[int]
    member: OrganizationMember
    def __init__(self, member: _Optional[_Union[OrganizationMember, _Mapping]] = ...) -> None: ...

class RemoveOrganizationMemberRequest(_message.Message):
    __slots__ = ("organization_id", "account_id")
    ORGANIZATION_ID_FIELD_NUMBER: _ClassVar[int]
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    organization_id: str
    account_id: str
    def __init__(self, organization_id: _Optional[str] = ..., account_id: _Optional[str] = ...) -> None: ...

class RemoveOrganizationMemberResponse(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class CreateOrganizationInvitationRequest(_message.Message):
    __slots__ = ("organization_id", "kind", "address")
    ORGANIZATION_ID_FIELD_NUMBER: _ClassVar[int]
    KIND_FIELD_NUMBER: _ClassVar[int]
    ADDRESS_FIELD_NUMBER: _ClassVar[int]
    organization_id: str
    kind: ContactKind
    address: str
    def __init__(self, organization_id: _Optional[str] = ..., kind: _Optional[_Union[ContactKind, str]] = ..., address: _Optional[str] = ...) -> None: ...

class CreateOrganizationInvitationResponse(_message.Message):
    __slots__ = ("invitation_id", "expire_time")
    INVITATION_ID_FIELD_NUMBER: _ClassVar[int]
    EXPIRE_TIME_FIELD_NUMBER: _ClassVar[int]
    invitation_id: str
    expire_time: _timestamp_pb2.Timestamp
    def __init__(self, invitation_id: _Optional[str] = ..., expire_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class OrganizationInvitation(_message.Message):
    __slots__ = ("invitation_id", "organization_id", "organization_name", "expire_time", "status", "address_hint")
    INVITATION_ID_FIELD_NUMBER: _ClassVar[int]
    ORGANIZATION_ID_FIELD_NUMBER: _ClassVar[int]
    ORGANIZATION_NAME_FIELD_NUMBER: _ClassVar[int]
    EXPIRE_TIME_FIELD_NUMBER: _ClassVar[int]
    STATUS_FIELD_NUMBER: _ClassVar[int]
    ADDRESS_HINT_FIELD_NUMBER: _ClassVar[int]
    invitation_id: str
    organization_id: str
    organization_name: str
    expire_time: _timestamp_pb2.Timestamp
    status: OrganizationInvitationStatus
    address_hint: str
    def __init__(self, invitation_id: _Optional[str] = ..., organization_id: _Optional[str] = ..., organization_name: _Optional[str] = ..., expire_time: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., status: _Optional[_Union[OrganizationInvitationStatus, str]] = ..., address_hint: _Optional[str] = ...) -> None: ...

class ListOrganizationInvitationsRequest(_message.Message):
    __slots__ = ("organization_id", "status", "page_size", "page_token")
    ORGANIZATION_ID_FIELD_NUMBER: _ClassVar[int]
    STATUS_FIELD_NUMBER: _ClassVar[int]
    PAGE_SIZE_FIELD_NUMBER: _ClassVar[int]
    PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    organization_id: str
    status: OrganizationInvitationStatus
    page_size: int
    page_token: str
    def __init__(self, organization_id: _Optional[str] = ..., status: _Optional[_Union[OrganizationInvitationStatus, str]] = ..., page_size: _Optional[int] = ..., page_token: _Optional[str] = ...) -> None: ...

class ListOrganizationInvitationsResponse(_message.Message):
    __slots__ = ("invitations", "next_page_token")
    INVITATIONS_FIELD_NUMBER: _ClassVar[int]
    NEXT_PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    invitations: _containers.RepeatedCompositeFieldContainer[OrganizationInvitation]
    next_page_token: str
    def __init__(self, invitations: _Optional[_Iterable[_Union[OrganizationInvitation, _Mapping]]] = ..., next_page_token: _Optional[str] = ...) -> None: ...

class RevokeOrganizationInvitationRequest(_message.Message):
    __slots__ = ("organization_id", "invitation_id")
    ORGANIZATION_ID_FIELD_NUMBER: _ClassVar[int]
    INVITATION_ID_FIELD_NUMBER: _ClassVar[int]
    organization_id: str
    invitation_id: str
    def __init__(self, organization_id: _Optional[str] = ..., invitation_id: _Optional[str] = ...) -> None: ...

class RevokeOrganizationInvitationResponse(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class LeaveOrganizationRequest(_message.Message):
    __slots__ = ("organization_id",)
    ORGANIZATION_ID_FIELD_NUMBER: _ClassVar[int]
    organization_id: str
    def __init__(self, organization_id: _Optional[str] = ...) -> None: ...

class LeaveOrganizationResponse(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class ListMyOrganizationInvitationsRequest(_message.Message):
    __slots__ = ("page_size", "page_token")
    PAGE_SIZE_FIELD_NUMBER: _ClassVar[int]
    PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    page_size: int
    page_token: str
    def __init__(self, page_size: _Optional[int] = ..., page_token: _Optional[str] = ...) -> None: ...

class ListMyOrganizationInvitationsResponse(_message.Message):
    __slots__ = ("invitations", "next_page_token")
    INVITATIONS_FIELD_NUMBER: _ClassVar[int]
    NEXT_PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    invitations: _containers.RepeatedCompositeFieldContainer[OrganizationInvitation]
    next_page_token: str
    def __init__(self, invitations: _Optional[_Iterable[_Union[OrganizationInvitation, _Mapping]]] = ..., next_page_token: _Optional[str] = ...) -> None: ...

class AcceptOrganizationInvitationRequest(_message.Message):
    __slots__ = ("invitation_id", "token")
    INVITATION_ID_FIELD_NUMBER: _ClassVar[int]
    TOKEN_FIELD_NUMBER: _ClassVar[int]
    invitation_id: str
    token: str
    def __init__(self, invitation_id: _Optional[str] = ..., token: _Optional[str] = ...) -> None: ...

class AcceptOrganizationInvitationResponse(_message.Message):
    __slots__ = ("membership",)
    MEMBERSHIP_FIELD_NUMBER: _ClassVar[int]
    membership: OrganizationMembership
    def __init__(self, membership: _Optional[_Union[OrganizationMembership, _Mapping]] = ...) -> None: ...

class DeclineOrganizationInvitationRequest(_message.Message):
    __slots__ = ("invitation_id", "token")
    INVITATION_ID_FIELD_NUMBER: _ClassVar[int]
    TOKEN_FIELD_NUMBER: _ClassVar[int]
    invitation_id: str
    token: str
    def __init__(self, invitation_id: _Optional[str] = ..., token: _Optional[str] = ...) -> None: ...

class DeclineOrganizationInvitationResponse(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class AdminListAccountsRequest(_message.Message):
    __slots__ = ("organization_id", "status", "query", "page_size", "page_token")
    ORGANIZATION_ID_FIELD_NUMBER: _ClassVar[int]
    STATUS_FIELD_NUMBER: _ClassVar[int]
    QUERY_FIELD_NUMBER: _ClassVar[int]
    PAGE_SIZE_FIELD_NUMBER: _ClassVar[int]
    PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    organization_id: str
    status: AccountStatus
    query: str
    page_size: int
    page_token: str
    def __init__(self, organization_id: _Optional[str] = ..., status: _Optional[_Union[AccountStatus, str]] = ..., query: _Optional[str] = ..., page_size: _Optional[int] = ..., page_token: _Optional[str] = ...) -> None: ...

class AdminListAccountsResponse(_message.Message):
    __slots__ = ("accounts", "next_page_token")
    ACCOUNTS_FIELD_NUMBER: _ClassVar[int]
    NEXT_PAGE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    accounts: _containers.RepeatedCompositeFieldContainer[Account]
    next_page_token: str
    def __init__(self, accounts: _Optional[_Iterable[_Union[Account, _Mapping]]] = ..., next_page_token: _Optional[str] = ...) -> None: ...

class AdminGetAccountRequest(_message.Message):
    __slots__ = ("account_id",)
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    account_id: str
    def __init__(self, account_id: _Optional[str] = ...) -> None: ...

class AdminGetAccountResponse(_message.Message):
    __slots__ = ("account",)
    ACCOUNT_FIELD_NUMBER: _ClassVar[int]
    account: Account
    def __init__(self, account: _Optional[_Union[Account, _Mapping]] = ...) -> None: ...

class SuspendAccountRequest(_message.Message):
    __slots__ = ("account_id", "reason")
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    REASON_FIELD_NUMBER: _ClassVar[int]
    account_id: str
    reason: str
    def __init__(self, account_id: _Optional[str] = ..., reason: _Optional[str] = ...) -> None: ...

class SuspendAccountResponse(_message.Message):
    __slots__ = ("account",)
    ACCOUNT_FIELD_NUMBER: _ClassVar[int]
    account: Account
    def __init__(self, account: _Optional[_Union[Account, _Mapping]] = ...) -> None: ...

class ReinstateAccountRequest(_message.Message):
    __slots__ = ("account_id", "reason")
    ACCOUNT_ID_FIELD_NUMBER: _ClassVar[int]
    REASON_FIELD_NUMBER: _ClassVar[int]
    account_id: str
    reason: str
    def __init__(self, account_id: _Optional[str] = ..., reason: _Optional[str] = ...) -> None: ...

class ReinstateAccountResponse(_message.Message):
    __slots__ = ("account",)
    ACCOUNT_FIELD_NUMBER: _ClassVar[int]
    account: Account
    def __init__(self, account: _Optional[_Union[Account, _Mapping]] = ...) -> None: ...
