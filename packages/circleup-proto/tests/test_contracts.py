"""CU-016: rules every contract must follow, beyond what buf lint checks."""
from __future__ import annotations

import importlib
import re

import pytest
from google.protobuf.descriptor import FieldDescriptor
from google.protobuf.descriptor_pb2 import MethodOptions

from circleup.common.v1 import errors_pb2, options_pb2
from circleup_grpc import errors
from circleup_grpc.registry import SERVICE_PORTS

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
