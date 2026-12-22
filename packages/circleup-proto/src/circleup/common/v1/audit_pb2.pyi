from google.protobuf.internal import enum_type_wrapper as _enum_type_wrapper
from google.protobuf import descriptor as _descriptor
from typing import ClassVar as _ClassVar

DESCRIPTOR: _descriptor.FileDescriptor

class AuditOperation(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    AUDIT_OPERATION_UNSPECIFIED: _ClassVar[AuditOperation]
    AUDIT_OPERATION_ACCOUNT_SUSPENDED: _ClassVar[AuditOperation]
    AUDIT_OPERATION_ACCOUNT_REINSTATED: _ClassVar[AuditOperation]
    AUDIT_OPERATION_GROUP_SUSPENDED: _ClassVar[AuditOperation]
    AUDIT_OPERATION_GROUP_REINSTATED: _ClassVar[AuditOperation]
    AUDIT_OPERATION_RULES_PUBLISHED: _ClassVar[AuditOperation]
    AUDIT_OPERATION_REPORT_RESOLVED: _ClassVar[AuditOperation]
    AUDIT_OPERATION_REPORTED_PHOTO_VIEWED: _ClassVar[AuditOperation]
    AUDIT_OPERATION_REPORTED_PHOTO_DELETED: _ClassVar[AuditOperation]
    AUDIT_OPERATION_ORGANIZATION_MEMBER_REMOVED: _ClassVar[AuditOperation]
    AUDIT_OPERATION_PHOTO_DELETED_BY_OWNER: _ClassVar[AuditOperation]
    AUDIT_OPERATION_CALL_ENDED_BY_OWNER: _ClassVar[AuditOperation]
    AUDIT_OPERATION_ORGANIZATION_ADMIN_APPOINTED: _ClassVar[AuditOperation]
AUDIT_OPERATION_UNSPECIFIED: AuditOperation
AUDIT_OPERATION_ACCOUNT_SUSPENDED: AuditOperation
AUDIT_OPERATION_ACCOUNT_REINSTATED: AuditOperation
AUDIT_OPERATION_GROUP_SUSPENDED: AuditOperation
AUDIT_OPERATION_GROUP_REINSTATED: AuditOperation
AUDIT_OPERATION_RULES_PUBLISHED: AuditOperation
AUDIT_OPERATION_REPORT_RESOLVED: AuditOperation
AUDIT_OPERATION_REPORTED_PHOTO_VIEWED: AuditOperation
AUDIT_OPERATION_REPORTED_PHOTO_DELETED: AuditOperation
AUDIT_OPERATION_ORGANIZATION_MEMBER_REMOVED: AuditOperation
AUDIT_OPERATION_PHOTO_DELETED_BY_OWNER: AuditOperation
AUDIT_OPERATION_CALL_ENDED_BY_OWNER: AuditOperation
AUDIT_OPERATION_ORGANIZATION_ADMIN_APPOINTED: AuditOperation
