"""What Media asks Group: may this account do this now, and within which limits?"""
from __future__ import annotations

import logging
from collections.abc import Awaitable
from dataclasses import dataclass

import grpc

from circleup.common.v1 import actions_pb2
from circleup.group.v1 import group_pb2, group_pb2_grpc
from circleup_grpc import FailedPrecondition, PermissionDenied, ServiceError, Unavailable

from .store import MAXIMUM_FILE_BYTES, MAXIMUM_GROUP_BYTES, Limits

log = logging.getLogger("media_svc.group")

_TYPES = {
    group_pb2.IMAGE_TYPE_JPEG: "image/jpeg",
    group_pb2.IMAGE_TYPE_PNG: "image/png",
    group_pb2.IMAGE_TYPE_WEBP: "image/webp",
}
_DENIALS: dict[str, tuple[type[ServiceError], str]] = {
    "NOT_A_MEMBER": (PermissionDenied, "You are not a member of this group"),
    "ACCOUNT_NOT_ACTIVE": (PermissionDenied, "The account is not active"),
    "AGE_NOT_ELIGIBLE": (PermissionDenied, "The age rules do not allow this"),
    "GROUP_NOT_ACTIVE": (FailedPrecondition, "The group's current state does not allow this"),
    "FEATURE_DISABLED": (FailedPrecondition, "This feature is switched off"),
    "REPORT_NOT_OPEN": (FailedPrecondition, "The report is closed"),
}


@dataclass(frozen=True)
class Access:
    is_owner: bool
    limits: Limits


@dataclass(frozen=True)
class ReportedPhoto:
    group_id: str
    photo_id: str
    #: Empty for an independent group.
    organization_id: str


class GroupClient:
    """Every failure becomes Unavailable, so a missing answer never looks like permission."""

    def __init__(self, channel: grpc.aio.Channel) -> None:
        self._stub = group_pb2_grpc.GroupServiceStub(channel)

    async def authorize(self, account_id: str, group_id: str, action: actions_pb2.Action) -> Access:
        """Raises the reason if Group refuses."""
        reply = await _call(self._stub.Authorize(
            group_pb2.AuthorizeRequest(account_id=account_id, group_id=group_id, action=action)))
        if not reply.allowed:
            raise _denied(reply.denial_reason)
        rules = reply.rules
        return Access(reply.role == group_pb2.MEMBER_ROLE_OWNER, Limits(
            frozenset(_TYPES[t] for t in rules.accepted_image_types if t in _TYPES),
            min(rules.maximum_image_bytes, MAXIMUM_FILE_BYTES), min(rules.group_storage_bytes, MAXIMUM_GROUP_BYTES)))

    async def authorize_reported_photo(self, account_id: str, report_id: str) -> ReportedPhoto:
        """Only for the administrators who handle the report, while it is open (CU-064)."""
        reply = await _call(self._stub.AuthorizeReportedPhoto(
            group_pb2.AuthorizeReportedPhotoRequest(account_id=account_id, report_id=report_id)))
        if not reply.allowed:
            raise _denied(reply.denial_reason)
        return ReportedPhoto(reply.group_id, reply.photo_id, reply.organization_id)


def _denied(reason: str) -> ServiceError:
    kind, message = _DENIALS.get(reason, (PermissionDenied, "You may not do this"))
    return kind(message, reason=reason if reason in _DENIALS else "PERMISSION_DENIED")


async def _call[T](call: Awaitable[T]) -> T:
    try:
        return await call
    except grpc.aio.AioRpcError as error:
        log.warning("group call failed", extra={"grpc_code": error.code().name})
        raise Unavailable("Permission could not be confirmed") from error
