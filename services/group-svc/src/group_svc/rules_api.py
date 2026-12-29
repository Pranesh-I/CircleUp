"""RPC handlers for administrators: rules and the audit log (CU-061)."""
from __future__ import annotations

import re

from circleup.group.v1 import group_pb2
from circleup_grpc import InvalidArgument

from . import admin, audit, paging, rule_publishing, rule_store
from .admin import Authority
from .base import Methods
from .models import RuleRevision
from .store import storable

SCOPES: dict[int, str] = {group_pb2.RULE_SCOPE_GLOBAL: "GLOBAL", group_pb2.RULE_SCOPE_REGION: "REGION",
                          group_pb2.RULE_SCOPE_ORGANIZATION: "ORGANIZATION"}
#: As Identity checks it.
_REGION = re.compile(r"[A-Z]{2}(-[A-Z0-9]{1,3})?")


def _scope(request) -> rule_store.Scope:
    scope, scope_id = SCOPES.get(request.scope), request.scope_id
    if scope is None:
        raise InvalidArgument("scope is required")
    if scope == "GLOBAL" and scope_id:
        raise InvalidArgument("The global scope has no scope_id")
    if scope == "REGION" and not _REGION.fullmatch(scope_id):
        raise InvalidArgument("scope_id must be a region code such as IN or IN-KA")
    if scope == "ORGANIZATION" and (not scope_id or not storable(scope_id)):
        raise InvalidArgument("scope_id must be an organization")
    return scope, scope_id


def _require_edit(who: Authority, scope: rule_store.Scope) -> None:
    """Global and regional rules belong to platform administrators, an organization's to its own administrators."""
    if not (scope[1] in who.organizations if scope[0] == "ORGANIZATION" else who.platform):
        raise admin.refused()


def _require_view(who: Authority, scope: rule_store.Scope) -> None:
    if not who.platform:
        _require_edit(who, scope)


def _message(revision: RuleRevision) -> group_pb2.RuleRevision:
    return group_pb2.RuleRevision(
        revision_id=str(revision.revision_id), revision=revision.revision, scope=f"RULE_SCOPE_{revision.scope}",
        scope_id=revision.scope_id, rules=rule_store.to_message(revision), reason=revision.reason,
        author_account_id=str(revision.author_account_id or ""), create_time=revision.create_time)


class RuleMethods(Methods):
    async def GetActiveRules(self, request, context):
        scope = _scope(request)
        who = await admin.authority(self._deps.identity)
        _require_view(who, scope)
        async with self._deps.sessions() as session:
            active = await rule_store.current(session, *scope)
            effective = await rule_store.compose_scope(session, scope, who.organizations.get(scope[1]))
        reply = group_pb2.GetActiveRulesResponse(effective=effective)
        if active:
            reply.active.CopyFrom(_message(active))
        return reply

    async def ListRuleRevisions(self, request, context):
        scope = _scope(request)
        size, after = paging.read(request.page_size, request.page_token)
        _require_view(await admin.authority(self._deps.identity), scope)
        async with self._deps.sessions() as session:
            found = await rule_store.history(session, *scope, after[1] if after else None, size + 1)
        page = found[:size]
        return group_pb2.ListRuleRevisionsResponse(
            revisions=[_message(r) for r in page],
            next_page_token=paging.token((page[-1].create_time, page[-1].revision_id)) if len(found) > size else "")

    async def CreateRuleRevision(self, request, context):
        scope, reason = _scope(request), admin.clean_reason(request.reason)
        who = await admin.authority(self._deps.identity)
        _require_edit(who, scope)
        region = who.organizations[scope[1]] if scope[0] == "ORGANIZATION" else None
        async with self._deps.sessions.begin() as session:
            revision = await rule_publishing.publish(
                session, *scope, request.rules, expected_revision=request.expected_revision, reason=reason,
                author=who.account_id, region=region)
            effective = await rule_store.compose_scope(session, scope, region)
            return group_pb2.CreateRuleRevisionResponse(revision=_message(revision), effective=effective)

    async def ListAuditEntries(self, request, context):
        """Platform administrators read everything, others only what concerns their own organizations."""
        size, after = paging.read(request.page_size, request.page_token)
        who = await admin.authority(self._deps.identity)
        scope = None if who.platform else set(who.organizations)
        if not storable(request.target_id) or not storable(request.organization_id):
            raise InvalidArgument("The filter is not valid")
        if request.organization_id:
            if scope is not None and request.organization_id not in scope:
                raise admin.refused()
            scope = {request.organization_id}
        async with self._deps.sessions() as session:
            found = await audit.entries(session, scope, request.target_id, after, size + 1)
        page = found[:size]
        return group_pb2.ListAuditEntriesResponse(
            entries=[audit.message(entry) for entry in page],
            next_page_token=paging.token((page[-1].create_time, page[-1].entry_id)) if len(found) > size else "")
