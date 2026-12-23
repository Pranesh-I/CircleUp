"""GroupService RPC handlers. The contract is proto/circleup/group/v1/group.proto.

Override a method to implement it. Methods that are not overridden return
UNIMPLEMENTED. Raise circleup_grpc errors for expected failures.
"""
from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from circleup.group.v1 import group_pb2, group_pb2_grpc
from circleup_grpc import InvalidArgument, Unavailable

from . import rule_store


class GroupService(group_pb2_grpc.GroupServiceServicer):
    def __init__(self, sessions: async_sessionmaker[AsyncSession] | None = None) -> None:
        self.sessions = sessions

    async def GetRegistrationRules(self, request: group_pb2.GetRegistrationRulesRequest,
                                   context) -> group_pb2.GetRegistrationRulesResponse:
        if self.sessions is None:
            raise Unavailable("The service is starting")
        if not request.region:
            raise InvalidArgument("The region is unknown", reason="REGION_UNKNOWN")
        async with self.sessions() as session:
            found = await rule_store.compose(session, request.region, request.organization_ids)
        return group_pb2.GetRegistrationRulesResponse(rules=rule_store.age_rules(found.rules), rules_revision=found.revision)
