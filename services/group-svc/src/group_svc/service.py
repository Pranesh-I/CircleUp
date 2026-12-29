"""GroupService RPC handlers for members and other services. The contract is proto/circleup/group/v1/group.proto.

Those for administrators are in rules_api.py, reports_api.py and moderation_api.py.

Override a method to implement it. Methods that are not overridden return
UNIMPLEMENTED. Raise circleup_grpc errors for expected failures.

Pattern for changes: ask Identity first, then open a transaction, lock the group and decide again. The lock is
never held during a network call, and a decision is never based on something that changed meanwhile.
"""
from __future__ import annotations

import uuid

from sqlalchemy import ColumnElement, and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from circleup.common.v1 import actions_pb2
from circleup.group.v1 import group_pb2
from circleup_grpc import (
    AlreadyExists,
    Conflict,
    FailedPrecondition,
    InvalidArgument,
    NotFound,
    PermissionDenied,
    ResourceExhausted,
    Unavailable,
    current_actor,
)

from . import chat, invitations, lifecycle, outbound, paging, policy, rule_store
from .blocks import blocked_by
from .blocks_api import BlockMethods
from .chat_api import ChatMethods
from .identity import Check, Eligibility, is_active
from .models import DESCRIPTION_LENGTH, NAME_LENGTH, Group, Invitation, Membership
from .moderation_api import ModerationMethods
from .policy import Relation
from .reports_api import ReportMethods
from .rules_api import RuleMethods
from .store import State, parse_id, storable

#: Tries when the age rules change between the Identity check and the commit.
RULE_RETRIES = 3
BATCH_LIMIT = 500
COLOURS = frozenset(group_pb2.GroupColour.values()) - {group_pb2.GROUP_COLOUR_UNSPECIFIED}
PICTURES = ("picture_photo_id", "banner_photo_id")
CHANNELS: dict[int, str] = {group_pb2.INVITATION_CHANNEL_LINK: "LINK", group_pb2.INVITATION_CHANNEL_EMAIL: "EMAIL",
                            group_pb2.INVITATION_CHANNEL_PHONE: "PHONE"}


def _clean_name(value: str) -> str:
    name = value.strip()
    if not 1 <= len(name) <= NAME_LENGTH or not name.isprintable():
        raise InvalidArgument(f"name must be 1 to {NAME_LENGTH} printable characters")
    return name


def _clean_description(value: str) -> str:
    description = value.strip()
    if len(description) > DESCRIPTION_LENGTH or not storable(description):
        raise InvalidArgument(f"description must be at most {DESCRIPTION_LENGTH} characters")
    return description


def _photo_id(value: str) -> uuid.UUID | None:
    """A photo of the album, or none. Media refuses a photo of another group when an app loads it."""
    if not value:
        return None
    photo_id = parse_id(value)
    if photo_id is None:
        raise InvalidArgument("This photo is not known")
    return photo_id


def _require_joinable(eligibility: Eligibility) -> None:
    """What creating and joining a group both need from the account."""
    if not is_active(eligibility):
        raise policy.denied("ACCOUNT_NOT_ACTIVE")
    if not eligibility.contact_verified:
        raise policy.denied("CONTACT_NOT_VERIFIED")
    if not eligibility.age_eligible:
        raise policy.denied("AGE_NOT_ELIGIBLE")


def _rules_changed() -> Conflict:
    return Conflict("The rules changed at the same moment. Try again")


def _invitation_message(invitation: Invitation, group_name: str) -> group_pb2.Invitation:
    return group_pb2.Invitation(
        invitation_id=str(invitation.invitation_id), group_id=str(invitation.group_id), group_name=group_name,
        channel=f"INVITATION_CHANNEL_{invitation.channel}",
        status=f"INVITATION_STATUS_{invitation.status}",
        expire_time=invitation.expire_time, address_hint=invitation.address_hint or "")


class GroupService(ChatMethods, BlockMethods, RuleMethods, ReportMethods, ModerationMethods):
    # --- CU-059: the rules that apply to a group ---

    async def GetEffectiveRules(self, request, context):
        _, state = await self._require(request.group_id, actions_pb2.ACTION_GROUP_VIEW)
        return group_pb2.GetEffectiveRulesResponse(rules=state.current.rules, rules_revision=state.current.revision)

    # --- CU-026: rules for registration ---

    async def GetRegistrationRules(self, request, context):
        if not request.region:
            raise InvalidArgument("The region is unknown", reason="REGION_UNKNOWN")
        async with self._deps.sessions() as session:
            found = await rule_store.compose(session, request.region, request.organization_ids)
        return group_pb2.GetRegistrationRulesResponse(rules=rule_store.age_rules(found.rules), rules_revision=found.revision)

    # --- CU-033: create ---

    async def CreateGroup(self, request, context):
        account_id = current_actor().account_id
        name, description = _clean_name(request.name), _clean_description(request.description)
        identity = self._deps.identity
        account = await identity.check(account_id)
        if not is_active(account):
            raise policy.denied("ACCOUNT_NOT_ACTIVE")
        region, organization_id = account.region, None
        if request.organization_id:
            organization = next((o for o in account.organizations if o.organization_id == request.organization_id), None)
            if organization is None:
                raise PermissionDenied("You are not a member of this organization")
            region, organization_id = organization.region, organization.organization_id
        if not region:
            raise FailedPrecondition("The region is not known", reason="REGION_UNKNOWN")

        for _ in range(RULE_RETRIES):
            async with self._deps.sessions() as session:
                checked = await self._deps.rules.effective(session, region, organization_id)
            _require_joinable(await identity.check(account_id, checked.join_ages))
            async with self._deps.sessions.begin() as session:
                current = await self._deps.rules.effective(session, region, organization_id)
                if current.join_ages != checked.join_ages:
                    continue
                group = Group(group_id=uuid.uuid4(), name=name, description=description, region=region,
                              organization_id=organization_id, owner_membership_id=uuid.uuid4(),
                              activate_time=func.now() if current.rules.group_minimum_size <= 1 else None)
                session.add(group)
                await session.flush()
                session.add(Membership(membership_id=group.owner_membership_id, group_id=group.group_id, account_id=account_id))
                await session.flush()
                await session.refresh(group)
                return group_pb2.CreateGroupResponse(group=State(group, account_id, 1, current).message())
        raise _rules_changed()

    # --- CU-034: list and detail ---

    async def ListMyGroups(self, request, context):
        account_id = current_actor().account_id
        size, after = paging.read(request.page_size, request.page_token)
        async with self._deps.sessions() as session:
            found = await self._groups.groups_of(session, account_id, after, size + 1)
        page = found[:size]
        return group_pb2.ListMyGroupsResponse(
            groups=[state.message() for state, _ in page],
            next_page_token=paging.token(page[-1][1]) if len(found) > size else "")

    async def GetGroup(self, request, context):
        _, state = await self._require(request.group_id, actions_pb2.ACTION_GROUP_VIEW)
        return group_pb2.GetGroupResponse(group=state.message())

    # --- CU-121: change the name, the description, the colour and the pictures ---

    async def UpdateGroup(self, request, context):
        """Only the owner. What is absent stays. A repeated request changes nothing."""
        action = actions_pb2.ACTION_GROUP_UPDATE
        wanted: dict[str, str | int | uuid.UUID | None] = {}
        if request.HasField("name"):
            wanted["name"] = _clean_name(request.name)
        if request.HasField("description"):
            wanted["description"] = _clean_description(request.description)
        if request.HasField("colour"):
            if request.colour not in COLOURS:
                raise InvalidArgument("This colour is not known")
            wanted["colour"] = request.colour
        for field in PICTURES:
            if request.HasField(field):
                wanted[field] = _photo_id(getattr(request, field))
        account_id, state = await self._require(request.group_id, action)
        async with self._deps.sessions.begin() as session:
            state = await self._lock(session, state.group.group_id, account_id, action)
            group = state.group
            different = {name: value for name, value in wanted.items() if getattr(group, name) != value}
            if different:
                if request.expected_version != group.version:
                    raise Conflict("The group has changed in the meantime", reason="STALE_VERSION")
                for name, value in different.items():
                    setattr(group, name, value)
                group.version += 1
                await session.flush()
            return group_pb2.UpdateGroupResponse(group=state.message())

    # --- CU-036: invitation links. CU-054: invitations to an address ---

    async def CreateInvitation(self, request, context):
        channel = CHANNELS.get(request.channel)
        if channel is None:
            raise InvalidArgument("channel is required")
        if channel != "LINK":
            return await self._invite_address(request.group_id, channel, request.address)
        if request.address:
            raise InvalidArgument("A link invitation has no address")
        account_id, state = await self._require(request.group_id, actions_pb2.ACTION_MEMBER_INVITE)
        async with self._deps.sessions.begin() as session:
            state = await self._lock(session, state.group.group_id, account_id, actions_pb2.ACTION_MEMBER_INVITE)
            invitation, token = await invitations.issue(
                session, state.group.group_id, account_id, self._deps.invitation_lifetime)
            message = _invitation_message(invitation, state.group.name)
        message.inviter_account_id = account_id
        return group_pb2.CreateInvitationResponse(invitation=message, token=token)

    async def _invite_address(self, group_id: str, channel: str, address: str) -> group_pb2.CreateInvitationResponse:
        """The answer is the same whether or not the address belongs to an account: Group never learns it."""
        action, sessions = actions_pb2.ACTION_MEMBER_INVITE, self._deps.sessions
        address = invitations.clean_address(channel, address)
        account_id, state = await self._require(group_id, action)
        key = state.group.group_id
        async with sessions.begin() as session:
            attempt = await invitations.reserve(session, account_id, key, self._deps.invitation_limits)
        try:
            reference = await self._deps.identity.contact_reference(channel, address)
        except Unavailable:
            async with sessions.begin() as session:
                await invitations.release(session, attempt)
            raise
        async with sessions.begin() as session:
            state = await self._lock(session, key, account_id, action)
            invitation = await invitations.issue_to(
                session, key, account_id, self._deps.invitation_lifetime, channel, address, reference)
            await outbound.send_invitation(session, invitation)
            message = _invitation_message(invitation, state.group.name)
        message.inviter_account_id = account_id
        return group_pb2.CreateInvitationResponse(invitation=message)

    # --- CU-055: list and withdraw. Resending is withdrawing and inviting again ---

    async def ListGroupInvitations(self, request, context):
        size, after = paging.read(request.page_size, request.page_token)
        if request.status not in group_pb2.InvitationStatus.values():
            raise InvalidArgument("status is unknown")
        status = group_pb2.InvitationStatus.Name(request.status).removeprefix("INVITATION_STATUS_") if request.status else ""
        _, state = await self._require(request.group_id, actions_pb2.ACTION_MEMBER_INVITE)
        async with self._deps.sessions() as session:
            found = await self._groups.invitations_of(session, state.group.group_id, status, after, size + 1)
        page = found[:size]
        reply = group_pb2.ListGroupInvitationsResponse(next_page_token=paging.token(
            (page[-1][0].create_time, page[-1][0].invitation_id)) if len(found) > size else "")
        for invitation, expired in page:
            message = _invitation_message(invitation, state.group.name)
            message.inviter_account_id = invitation.inviter_account_id
            if expired:
                message.status = group_pb2.INVITATION_STATUS_EXPIRED
            reply.invitations.append(message)
        return reply

    async def RevokeInvitation(self, request, context):
        """Accepting locks the group too, so an invitation is either used or withdrawn, never both."""
        action = actions_pb2.ACTION_MEMBER_INVITE
        account_id, state = await self._require(request.group_id, action)
        async with self._deps.sessions.begin() as session:
            state = await self._lock(session, state.group.group_id, account_id, action)
            key = parse_id(request.invitation_id)
            invitation = await session.get(Invitation, key, with_for_update=True) if key else None
            if invitation is None or invitation.group_id != state.group.group_id:
                raise invitations.invalid()
            if invitation.status == "PENDING":
                invitations.withdraw(invitation)
            elif invitation.status != "REVOKED":
                raise invitations.invalid()  # it was already used or declined
        return group_pb2.RevokeInvitationResponse()

    async def ListMyInvitations(self, request, context):
        account_id = current_actor().account_id
        size, after = paging.read(request.page_size, request.page_token)
        references = await self._deps.identity.my_contact_references()
        wanted = and_(invitations.addressed_to(references), Invitation.inviter_account_id.not_in(blocked_by(account_id)))
        async with self._deps.sessions() as session:
            found = await self._groups.invitations_to(session, wanted, after, size + 1)
        page = found[:size]
        names = await self._deps.identity.display_names({i.inviter_account_id for i, _ in page})
        reply = group_pb2.ListMyInvitationsResponse(next_page_token=paging.token(
            (page[-1][0].create_time, page[-1][0].invitation_id)) if len(found) > size else "")
        for invitation, group_name in page:
            message = _invitation_message(invitation, group_name)
            message.inviter_display_name = names.get(invitation.inviter_account_id, "")
            reply.invitations.append(message)
        return reply

    # --- CU-037, CU-038: preview, accept and decline ---

    async def ResolveInvitation(self, request, context):
        current_actor()
        async with self._deps.sessions() as session:
            invitation = (await invitations.find(session, invitations.by_token(request.token))).require_open()
            state = await self._groups.state(session, invitation.group_id)
        if state is None or state.status in policy.ENDED:
            raise policy.denied("GROUP_NOT_ACTIVE")
        # An invited person learns the inviter's name and nothing else about the members.
        message = _invitation_message(invitation, state.group.name)
        inviter = invitation.inviter_account_id
        message.inviter_display_name = (await self._deps.identity.display_names({inviter})).get(inviter, "")
        return group_pb2.ResolveInvitationResponse(invitation=message, member_count=state.member_count)

    async def _credential(self, request, account_id: str) -> ColumnElement[bool]:
        """Which invitation the caller may answer. An ID is not a secret, so it needs a matching verified contact."""
        kind = request.WhichOneof("credential")
        if kind is None:
            raise InvalidArgument("token or invitation_id is required")
        if kind == "token":
            return invitations.by_token(request.token)
        return invitations.by_id(request.invitation_id, account_id, await self._deps.identity.my_contact_references())

    async def AcceptInvitation(self, request, context):
        account_id = current_actor().account_id
        credential = await self._credential(request, account_id)
        for _ in range(RULE_RETRIES):
            async with self._deps.sessions() as session:
                found = await invitations.find(session, credential)
                if not found.answered_by(account_id, "ACCEPTED"):
                    found.require_open()
                group_id = found.invitation.group_id
                before = await self._groups.state(session, group_id)
            if before is None:
                raise invitations.invalid()
            _require_joinable(await self._deps.identity.check(account_id, before.current.join_ages))
            async with self._deps.sessions.begin() as session:
                state = await self._groups.state(session, group_id, lock=True)
                found = await invitations.find(session, credential, lock=True)
                if state is None or state.status in policy.ENDED:
                    raise policy.denied("GROUP_NOT_ACTIVE")
                if state.current.join_ages != before.current.join_ages:
                    continue
                member = (await self._groups.relation(session, state, account_id)).current
                if member and found.answered_by(account_id, "ACCEPTED"):
                    return group_pb2.AcceptInvitationResponse(group=state.message())  # a repeated request
                invitation = found.require_open()
                if member:
                    raise AlreadyExists("You are already a member of this group")
                if state.member_count >= state.current.rules.group_maximum_size:
                    raise ResourceExhausted("The group is full", reason="GROUP_FULL")
                session.add(Membership(membership_id=uuid.uuid4(), group_id=group_id, account_id=account_id,
                                       join_time=func.clock_timestamp()))
                invitations.answer(invitation, account_id, "ACCEPTED")
                await lifecycle.changed(self._groups, session, state)
                return group_pb2.AcceptInvitationResponse(group=await self._message(session, group_id))
        raise _rules_changed()

    async def DeclineInvitation(self, request, context):
        """Always possible, so it never asks the rules. Only an invitation to an address needs Identity."""
        account_id = current_actor().account_id
        credential = await self._credential(request, account_id)
        async with self._deps.sessions.begin() as session:
            found = await invitations.find(session, credential, lock=True)
            if not found.answered_by(account_id, "DECLINED"):
                invitations.answer(found.require_open(), account_id, "DECLINED")
        return group_pb2.DeclineInvitationResponse()

    # --- CU-039: members and roles ---

    async def ListMembers(self, request, context):
        size, after = paging.read(request.page_size, request.page_token)
        _, state = await self._require(request.group_id, actions_pb2.ACTION_GROUP_VIEW)
        async with self._deps.sessions() as session:
            found = await self._groups.members(session, state.group.group_id, after, size + 1)
            page = found[:size]
            seen = await chat.last_seen(session, [m.account_id for m in page])
        return group_pb2.ListMembersResponse(
            members=[chat.with_presence(state.role(m), seen.get(m.account_id)) for m in page],
            next_page_token=paging.token((page[-1].join_time, page[-1].membership_id)) if len(found) > size else "")

    async def RemoveMember(self, request, context):
        action = actions_pb2.ACTION_MEMBER_REMOVE
        account_id, state = await self._require(request.group_id, action)
        if request.account_id == account_id:
            raise FailedPrecondition("Transfer the group before leaving it", reason="OWNER_MUST_TRANSFER")
        async with self._deps.sessions.begin() as session:
            state = await self._lock(session, state.group.group_id, account_id, action)
            member = await self._current_member(session, state.group.group_id, request.account_id)
            await lifecycle.end(self._groups, session, state, member, "MEMBER_REMOVED")
        return group_pb2.RemoveMemberResponse()

    # --- CU-056: leave ---

    async def LeaveGroup(self, request, context):
        """Always possible for a member, also in a suspended group and while Identity is down.

        The last member closes the group by leaving it. A repeated request changes nothing.
        """
        account_id = current_actor().account_id
        async with self._deps.sessions.begin() as session:
            state = await self._groups.state(session, parse_id(request.group_id), lock=True)
            relation = await self._groups.relation(session, state, account_id)
            if state is None or relation is Relation.NONE:
                raise policy.denied("NOT_A_MEMBER")
            if relation is Relation.OWNER and state.member_count == 1:
                await lifecycle.close(self._groups, session, state)
            elif relation is Relation.OWNER:
                raise FailedPrecondition("Transfer the group before leaving it", reason="OWNER_MUST_TRANSFER")
            elif relation is Relation.MEMBER:
                member = await self._current_member(session, state.group.group_id, account_id)
                await lifecycle.end(self._groups, session, state, member, "MEMBER_LEFT")
        return group_pb2.LeaveGroupResponse()

    # --- CU-057: ownership and closing ---

    async def TransferOwnership(self, request, context):
        action, target = actions_pb2.ACTION_OWNERSHIP_TRANSFER, request.new_owner_account_id
        account_id, state = await self._require(request.group_id, action)
        if target == account_id:
            raise InvalidArgument("You already own this group")
        for _ in range(RULE_RETRIES):
            ages = state.current.join_ages
            async with self._deps.sessions() as session:
                await self._current_member(session, state.group.group_id, target)
            # Like after an account deletion: nobody gets a group that they could not use.
            account = await self._deps.identity.check(target, ages)
            if not is_active(account) or not account.age_eligible:
                raise FailedPrecondition("This member cannot own the group at the moment")
            async with self._deps.sessions.begin() as session:
                state = await self._lock(session, state.group.group_id, account_id, action)
                if state.current.join_ages != ages:
                    continue
                member = await self._current_member(session, state.group.group_id, target)
                state.group.owner_membership_id = member.membership_id
                await lifecycle.changed(self._groups, session, state)
                return group_pb2.TransferOwnershipResponse(group=await self._message(session, state.group.group_id))
        raise _rules_changed()

    async def CloseGroup(self, request, context):
        action = actions_pb2.ACTION_GROUP_CLOSE
        account_id, state = await self._require(request.group_id, action)
        async with self._deps.sessions.begin() as session:
            state = await self._lock(session, state.group.group_id, account_id, action)
            await lifecycle.close(self._groups, session, state)
            return group_pb2.CloseGroupResponse(group=await self._message(session, state.group.group_id))

    async def _current_member(self, session: AsyncSession, group_id: uuid.UUID, account_id: str) -> Membership:
        members = await self._groups.members(session, group_id)
        member = next((m for m in members if m.account_id == account_id), None)
        if member is None:
            raise NotFound("This account is not a member of the group", reason="NOT_A_MEMBER")
        return member

    async def _message(self, session: AsyncSession, group_id: uuid.UUID) -> group_pb2.Group:
        """The group as this transaction leaves it."""
        state = await self._groups.state(session, group_id)
        if state is None:
            raise policy.denied("NOT_A_MEMBER")
        return state.message()

    async def AuthorizeProfiles(self, request, context):
        if len(request.target_account_ids) > BATCH_LIMIT:
            raise InvalidArgument(f"At most {BATCH_LIMIT} accounts per call")
        if not request.account_id or not storable(request.account_id):
            return group_pb2.AuthorizeProfilesResponse()
        async with self._deps.sessions() as session:
            visible = await self._groups.visible_profiles(session, request.account_id, request.target_account_ids)
        return group_pb2.AuthorizeProfilesResponse(visible_account_ids=sorted(visible))

    async def GetGroupName(self, request, context):
        async with self._deps.sessions() as session:
            name = await session.scalar(select(Group.name).where(Group.group_id == parse_id(request.group_id)))
        return group_pb2.GetGroupNameResponse(name=name or "")

    # --- CU-040: central authorization ---

    async def Authorize(self, request, context):
        decision = await self._decide(request.account_id, request.group_id, request.action)
        reply = group_pb2.AuthorizeResponse(allowed=not decision.reason, denial_reason=decision.reason)
        state = decision.state
        if state is None:
            return reply  # a stranger's request reveals nothing about the group
        reply.group_status, reply.role = state.status, decision.relation.role
        reply.rules.CopyFrom(state.current.rules)
        reply.rules_revision = state.current.revision
        if reply.allowed and decision.relation.current:
            async with self._deps.sessions() as session:
                members = await self._groups.members(session, state.group.group_id)
            reply.member_account_ids.extend(m.account_id for m in members)
        return reply

    async def AuthorizeSessions(self, request, context):
        """Three queries and one Identity call, however many sessions are asked about."""
        asked = request.sessions
        if len(asked) > BATCH_LIMIT:
            raise InvalidArgument(f"At most {BATCH_LIMIT} sessions per call")
        group_ids = {i for s in asked if (i := parse_id(s.group_id))}
        async with self._deps.sessions() as session:
            states = await self._groups.states(session, group_ids)
            pairs = [(states.get(parse_id(s.group_id) or uuid.UUID(int=0)), s.account_id) for s in asked]
            relations = await self._groups.relations(session, [(state, account) for state, account in pairs if state])
        reasons: list[str] = []
        checks: dict[tuple[str, int | None, int | None], list[int]] = {}
        for index, one in enumerate(asked):
            state = states.get(parse_id(one.group_id) or uuid.UUID(int=0))
            relation = relations.get((state.group.group_id, one.account_id), Relation.NONE) if state else Relation.NONE
            if state is None or relation is Relation.NONE:
                reasons.append("NOT_A_MEMBER")
                continue
            reasons.append(policy.denial(one.action, relation, state.status, state.member_count, state.current.rules))
            if not reasons[-1]:
                checks.setdefault((one.account_id, *state.current.join_ages), []).append(index)
        if checks:
            answers = await self._deps.identity.check_many(
                [Check(account_id=account, minimum_age=low, maximum_age=high) for account, low, high in checks])
            for indexes, answer in zip(checks.values(), answers, strict=True):
                for index in indexes:
                    reasons[index] = policy.account_denial(
                        asked[index].action, active=is_active(answer), age_eligible=answer.age_eligible)
        return group_pb2.AuthorizeSessionsResponse(
            decisions=[group_pb2.SessionDecision(allowed=not r, denial_reason=r) for r in reasons])
