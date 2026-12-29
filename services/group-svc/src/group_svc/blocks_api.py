"""RPC handlers for blocking somebody (CU-228). The data is in blocks.py."""
from __future__ import annotations

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert

from circleup.group.v1 import group_pb2
from circleup_grpc import InvalidArgument, NotFound, Unavailable, current_actor

from . import invitations
from .base import Methods
from .blocks import have_met
from .models import Block
from .store import storable


class BlockMethods(Methods):
    async def BlockAccount(self, request, context):
        account_id, kind = current_actor().account_id, request.WhichOneof("target")
        if kind is None:
            raise InvalidArgument("blocked_account_id or invitation_id is required")
        references = await self._deps.identity.my_contact_references() if kind == "invitation_id" else []
        async with self._deps.sessions.begin() as session:
            if kind == "invitation_id":
                found = await invitations.find(session, invitations.by_id(request.invitation_id, account_id, references))
                target = found.invitation.inviter_account_id
            else:
                target = request.blocked_account_id
                if target != account_id and (not storable(target) or not await have_met(session, account_id, target)):
                    raise NotFound("This person was not found")
            if target == account_id:
                raise InvalidArgument("You cannot block yourself")
            await session.execute(insert(Block).values(account_id=account_id, blocked_account_id=target)
                                  .on_conflict_do_nothing())
        return group_pb2.BlockAccountResponse()

    async def UnblockAccount(self, request, context):
        account_id = current_actor().account_id
        if storable(request.account_id):
            async with self._deps.sessions.begin() as session:
                await session.execute(delete(Block).where(
                    Block.account_id == account_id, Block.blocked_account_id == request.account_id))
        return group_pb2.UnblockAccountResponse()

    async def ListBlockedAccounts(self, request, context):
        account_id = current_actor().account_id
        async with self._deps.sessions() as session:
            found = list(await session.scalars(select(Block).where(Block.account_id == account_id)
                                               .order_by(Block.create_time.desc(), Block.blocked_account_id)))
        try:
            names = await self._deps.identity.display_names({b.blocked_account_id for b in found})
        except Unavailable:
            names = {}  # unblocking must not depend on Identity
        return group_pb2.ListBlockedAccountsResponse(accounts=[group_pb2.BlockedAccount(
            account_id=b.blocked_account_id, display_name=names.get(b.blocked_account_id, ""), create_time=b.create_time)
            for b in found])
