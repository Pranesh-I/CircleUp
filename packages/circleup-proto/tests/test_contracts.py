"""CU-016: rules every contract must follow, beyond what buf lint checks."""
from __future__ import annotations

import importlib
import re
from pathlib import Path

import pytest
from google.protobuf.descriptor import FieldDescriptor
from google.protobuf.descriptor_pb2 import MethodOptions

from circleup.common.v1 import audit_pb2, errors_pb2, events_pb2, options_pb2
from circleup_grpc import errors
from circleup_grpc.registry import SERVICE_PEERS, SERVICE_PORTS

REPO = Path(__file__).resolve().parents[3]
DOMAINS = [service.removesuffix("-svc") for service in SERVICE_PORTS]
FILES = {d: importlib.import_module(f"circleup.{d}.v1.{d}_pb2").DESCRIPTOR for d in DOMAINS}
METHODS = [m for d, f in FILES.items() for m in f.services_by_name[f"{d.capitalize()}Service"].methods]
MESSAGES = [m for f in FILES.values() for m in f.message_types_by_name.values()]
PUBLIC = [m for m in METHODS if m.GetOptions().HasExtension(options_pb2.http)]


def reachable(message, seen=None):
    seen = {} if seen is None else seen
    if message.full_name not in seen:
        seen[message.full_name] = message
        for field in message.fields:
            if field.message_type:
                reachable(field.message_type, seen)
    return seen.values()


def test_each_domain_has_exactly_one_service():
    for domain, file in FILES.items():
        assert list(file.services_by_name) == [f"{domain.capitalize()}Service"]


@pytest.mark.parametrize("method", PUBLIC, ids=lambda m: m.full_name)
def test_public_route_is_well_formed(method):
    route = method.GetOptions().Extensions[options_pb2.http]
    assert re.fullmatch(r"/v1(/([a-z0-9-]+|\{[a-z_]+\}))+", route.path)
    assert route.method != options_pb2.HTTP_METHOD_UNSPECIFIED and not method.server_streaming
    fields = method.input_type.fields_by_name
    for name in re.findall(r"\{(\w+)\}", route.path):
        assert fields[name].type == FieldDescriptor.TYPE_STRING and not fields[name].is_repeated
    if route.method in (options_pb2.HTTP_METHOD_GET, options_pb2.HTTP_METHOD_DELETE):
        nested = [f.name for f in method.input_type.fields
                  if f.message_type and f.message_type.full_name != "google.protobuf.Timestamp"]
        assert not nested, "query parameters must be scalars or timestamps"
    for message in (*reachable(method.input_type), *reachable(method.output_type)):
        assert all(f.type != FieldDescriptor.TYPE_BYTES for f in message.fields), "file bytes never cross the gateway"


def test_routes_are_unique():
    keys = [(r.method, re.sub(r"\{\w+\}", "{}", r.path))
            for r in (m.GetOptions().Extensions[options_pb2.http] for m in PUBLIC)]
    assert len(keys) == len(set(keys))


def test_only_reads_are_declared_retryable():
    for method in METHODS:
        safe = method.GetOptions().idempotency_level == MethodOptions.NO_SIDE_EFFECTS
        if method in PUBLIC:
            route = method.GetOptions().Extensions[options_pb2.http]
            assert safe == (route.method == options_pb2.HTTP_METHOD_GET), method.full_name
        elif safe:
            assert re.match(r"Get|Check|Resolve|Authorize", method.name), method.full_name


def test_clients_cannot_name_the_actor():
    for method in PUBLIC:
        names = set(method.input_type.fields_by_name)
        assert not {n for n in names if re.search(r"actor|caller|creator|initiator|proposer|reporter|uploader", n)}
        # An account_id in a public request always names a target, never the caller.
        if "account_id" in names:
            assert "{account_id}" in method.GetOptions().Extensions[options_pb2.http].path, method.full_name


def test_birth_date_only_enters_at_registration():
    holders = {m.full_name for m in MESSAGES for f in m.fields if re.search(r"birth|\bdob\b|^age$|completed_age", f.name)}
    assert holders == {"circleup.identity.v1.RegisterAccountRequest"}


def test_money_and_sizes_are_integers():
    for message in MESSAGES:
        for field in message.fields:
            if field.name.endswith(("_minor", "_bytes", "byte_size", "basis_points")):
                assert field.type in (FieldDescriptor.TYPE_INT64, FieldDescriptor.TYPE_INT32), field.full_name
            if field.type in (FieldDescriptor.TYPE_DOUBLE, FieldDescriptor.TYPE_FLOAT):
                assert field.name in {"latitude", "longitude", "accuracy_meters"}, field.full_name


def test_lists_are_paged():
    for method in METHODS:
        if "next_page_token" in method.output_type.fields_by_name:
            assert {"page_size", "page_token"} <= set(method.input_type.fields_by_name), method.full_name


def test_platform_reasons_are_in_the_shared_enum():
    reasons = {v.removeprefix("ERROR_REASON_") for v in errors_pb2.ErrorReason.keys()}
    platform = {c.default_reason for c in errors.ServiceError.__subclasses__()}
    assert platform | {"INTERNAL", "UNKNOWN", "NOT_IMPLEMENTED", "PEER_IDENTITY_MISSING", "PEER_NOT_AUTHORIZED"} <= reasons


def callers(method):
    return set(method.GetOptions().Extensions[options_pb2.callers])


def rpc(domain, name):
    return FILES[domain].services_by_name[f"{domain.capitalize()}Service"].methods_by_name[name]


def message(domain, name):
    return FILES[domain].message_types_by_name[name].fields_by_name


def test_declared_callers_are_the_whole_dependency_graph():
    """Every internal method names its callers, and together they equal the service allowlists."""
    for domain in DOMAINS:
        methods = FILES[domain].services_by_name[f"{domain.capitalize()}Service"].methods
        graph = {"api-gateway"}
        for method in methods:
            assert bool(callers(method)) == (method not in PUBLIC), method.full_name
            graph |= callers(method)
        assert graph == SERVICE_PEERS[f"{domain}-svc"], domain


EVENTS = {f.message_type.name: f.message_type.GetOptions().Extensions[options_pb2.event]
          for f in events_pb2.DomainEvent.DESCRIPTOR.oneofs_by_name["payload"].fields}


def test_every_event_is_routed_between_known_services():
    keys = [e.routing_key for e in EVENTS.values()]
    assert len(keys) == len(set(keys)) and all(re.fullmatch(r"[a-z]+\.[a-z_]+", k) for k in keys)
    for name, event in EVENTS.items():
        producers, consumers = set(event.producers), set(event.consumers)
        assert producers and consumers and producers | consumers <= set(SERVICE_PORTS), name
        assert not producers & consumers, name


def test_account_deletion_reaches_every_other_service_and_is_confirmed():
    others = set(SERVICE_PORTS) - {"identity-svc"}
    assert set(EVENTS["AccountDeleted"].consumers) == others
    assert set(EVENTS["AccountDataErased"].producers) == others
    assert list(EVENTS["AccountDataErased"].consumers) == ["identity-svc"]
    assert "deletion_event_id" in events_pb2.AccountDataErased.DESCRIPTOR.fields_by_name


def test_audit_events_reach_group_only():
    event = EVENTS["AuditRecorded"]
    assert set(event.producers) == {"identity-svc", "media-svc", "call-svc"} and list(event.consumers) == ["group-svc"]
    entry = message("group", "AuditEntry")
    assert entry["operation"].enum_type == audit_pb2.AuditOperation.DESCRIPTOR
    assert {"producer", "report_id", "group_id"} <= set(entry)


def test_events_carry_no_personal_data():
    fields = {f.name for m in events_pb2.DESCRIPTOR.message_types_by_name.values() for f in m.fields}
    assert not {f for f in fields if re.search(r"birth|email|phone|address|name$|latitude|longitude|token|url|contact", f)}


def test_reported_photo_is_reachable_only_through_its_report():
    for name in ("ViewReportedPhoto", "DeleteReportedPhoto"):
        method = rpc("media", name)
        route = method.GetOptions().Extensions[options_pb2.http]
        assert route.path.startswith("/v1/admin/reports/{report_id}/")
        assert set(method.input_type.fields_by_name) <= {"report_id", "reason"}, "no photo or group can be chosen"
        assert method.GetOptions().idempotency_level != MethodOptions.NO_SIDE_EFFECTS, "each call is audited"
    assert "reason" in message("media", "DeleteReportedPhotoRequest")
    assert callers(rpc("group", "AuthorizeReportedPhoto")) == {"media-svc"}


def test_existing_accounts_can_answer_organization_invitations():
    for name in ("AcceptOrganizationInvitation", "DeclineOrganizationInvitation"):
        method = rpc("identity", name)
        route = method.GetOptions().Extensions[options_pb2.http]
        assert route.auth == options_pb2.AUTH_POLICY_UNSPECIFIED, "an active account is required"
        assert {f.name for f in method.input_type.oneofs_by_name["credential"].fields} == {"invitation_id", "token"}


def test_event_calls_choose_a_kind_and_never_start_media():
    kind = FILES["call"].enum_types_by_name["CallKind"]
    for name in ("Event", "CreateEventRequest", "UpdateEventRequest", "CallOrNotifyRequest"):
        assert message("event", name)["call_kind"].enum_type == kind, name
    assert "join_with_media_off" in message("call", "JoinCallResponse")
    assert "trigger_id" in message("call", "StartEventCallRequest")


def test_scope_comes_from_trusted_data():
    assert "region" not in message("group", "CreateGroupRequest")
    assert "organization_id" not in message("identity", "RegisterAccountRequest")
    assert "region" not in message("identity", "RegisterAccountRequest")
    assert {"platform_role", "region", "organizations"} <= set(message("identity", "CheckEligibilityResponse"))


def test_organization_membership_can_be_managed_and_ended():
    for name in ("ListOrganizationInvitations", "RevokeOrganizationInvitation", "LeaveOrganization"):
        assert rpc("identity", name) in PUBLIC
    assert not set(message("identity", "LeaveOrganizationRequest")) - {"organization_id"}, "only the caller can leave"
    assert "address" not in message("identity", "OrganizationInvitation")


def test_reports_have_a_category_and_a_review_step():
    group = FILES["group"].enum_types_by_name
    assert {"REPORT_STATUS_OPEN", "REPORT_STATUS_REVIEWING", "REPORT_STATUS_RESOLVED", "REPORT_STATUS_DISMISSED"} <= set(
        group["ReportStatus"].values_by_name)
    assert len(group["ReportCategory"].values) == 6
    assert "category" in message("group", "CreateReportRequest") and "category" in message("group", "Report")
    assert rpc("group", "StartReportReview") in PUBLIC


def test_audit_covers_every_removal_and_suspension():
    names = {n.removeprefix("AUDIT_OPERATION_") for n in audit_pb2.AuditOperation.keys()}
    assert {"ACCOUNT_SUSPENDED", "ACCOUNT_REINSTATED", "GROUP_SUSPENDED", "GROUP_REINSTATED", "ORGANIZATION_MEMBER_REMOVED",
            "REPORTED_PHOTO_VIEWED", "REPORTED_PHOTO_DELETED", "PHOTO_DELETED_BY_OWNER", "CALL_ENDED_BY_OWNER",
            "ORGANIZATION_ADMIN_APPOINTED"} <= names
    assert "group_id" in events_pb2.AuditRecorded.DESCRIPTOR.fields_by_name


def test_region_is_not_shown_to_other_members():
    assert "region" not in message("identity", "Profile") and "region" not in message("group", "Member")


def test_writes_that_must_not_happen_twice_require_an_idempotency_key():
    required = {m.name for m in PUBLIC if m.GetOptions().Extensions[options_pb2.http].idempotency_key_required}
    assert required == {"CreateExpense", "ProposeSettlement", "SendChatMessage"}
    assert {"ERROR_REASON_IDEMPOTENCY_KEY_REQUIRED", "ERROR_REASON_IDEMPOTENCY_KEY_REUSED"} <= set(errors_pb2.ErrorReason.keys())


def test_profiles_need_a_relationship_or_a_named_service():
    assert callers(rpc("group", "AuthorizeProfiles")) == {"identity-svc"}
    assert "account_id" in message("group", "AuthorizeProfilesRequest"), "the decision depends on who asks"
    assert callers(rpc("identity", "GetProfilesForService")) == {"expense-svc", "group-svc", "notification-svc"}
    assert callers(rpc("group", "GetGroupName")) == {"notification-svc"}
    assert set(message("group", "GetGroupNameResponse")) == {"name"}
    assert set(message("identity", "Profile")) == {"account_id", "display_name", "avatar_url"}
    for name in ("Obligation", "Settlement"):
        assert "counterparty_display_name" in message("expense", name), "a former member can see whom they owe"


def test_active_sessions_can_be_rechecked_in_batches():
    assert callers(rpc("group", "AuthorizeSessions")) == {"location-svc", "call-svc"}
    assert callers(rpc("identity", "CheckEligibilityBatch")) == {"api-gateway", "group-svc"}
    assert message("group", "AuthorizeSessionsRequest")["sessions"].message_type.name == "AuthorizeRequest"
    assert "sessions_valid_after" in message("identity", "CheckEligibilityResponse")


def test_identity_and_group_never_wait_for_each_other():
    """A method that one of them calls on the other must be documented as never calling back."""
    source = {d: (REPO / f"proto/circleup/{d}/v1/{d}.proto").read_text(encoding="utf-8") for d in ("identity", "group")}
    for domain, other in (("identity", "group"), ("group", "identity")):
        for method in METHODS:
            if method.containing_service.file.name.startswith(f"circleup/{domain}/") and f"{other}-svc" in callers(method):
                comment = source[domain].split(f"  rpc {method.name}(")[0].rsplit("\n\n", 1)[-1].rsplit("\n  }\n", 1)[-1]
                assert f"Never calls {other.capitalize()}" in comment, method.full_name


def test_an_organization_keeps_an_administrator():
    assert "ERROR_REASON_LAST_ORGANIZATION_ADMIN" in errors_pb2.ErrorReason.keys()
    assert "reason" in message("identity", "SetOrganizationMemberRoleRequest"), "recovery is audited with a reason"
