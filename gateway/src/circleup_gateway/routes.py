"""Public route table, read from the ``http`` option on each RPC."""
from __future__ import annotations

import importlib
import re
from dataclasses import dataclass
from functools import cached_property

from google.protobuf import message_factory
from google.protobuf.descriptor import FieldDescriptor, MethodDescriptor
from google.protobuf.message import Message

from circleup.common.v1 import options_pb2
from circleup_grpc.registry import SERVICE_PORTS

_METHOD_PREFIX = "HTTP_METHOD_"


@dataclass(frozen=True)
class Route:
    service: str
    rpc: MethodDescriptor
    http_method: str
    #: Path with JSON parameter names, for example /v1/groups/{groupId}.
    path: str
    status: int
    allows_unregistered: bool
    requires_idempotency_key: bool

    @property
    def domain(self) -> str:
        return self.service.removesuffix("-svc")

    @property
    def operation_id(self) -> str:
        return self.rpc.name[0].lower() + self.rpc.name[1:]

    @property
    def grpc_path(self) -> str:
        return f"/{self.rpc.containing_service.full_name}/{self.rpc.name}"

    @property
    def has_body(self) -> bool:
        return self.http_method in ("POST", "PUT", "PATCH") and bool(self.free_fields)

    @cached_property
    def path_fields(self) -> dict[str, FieldDescriptor]:
        names = set(re.findall(r"\{(\w+)\}", self.path))
        return {f.json_name: f for f in self.rpc.input_type.fields if f.json_name in names}

    @cached_property
    def free_fields(self) -> dict[str, FieldDescriptor]:
        """Request fields that come from the query or the body."""
        return {f.json_name: f for f in self.rpc.input_type.fields if f.json_name not in self.path_fields}

    @cached_property
    def request_class(self) -> type[Message]:
        return message_factory.GetMessageClass(self.rpc.input_type)

    @cached_property
    def response_class(self) -> type[Message]:
        return message_factory.GetMessageClass(self.rpc.output_type)


def load_routes() -> tuple[Route, ...]:
    routes = []
    for service in SERVICE_PORTS:
        domain = service.removesuffix("-svc")
        module = importlib.import_module(f"circleup.{domain}.v1.{domain}_pb2")
        for descriptor in module.DESCRIPTOR.services_by_name.values():
            for rpc in descriptor.methods:
                if not rpc.GetOptions().HasExtension(options_pb2.http):
                    continue  # internal
                option = rpc.GetOptions().Extensions[options_pb2.http]
                path = option.path
                for name in re.findall(r"\{(\w+)\}", path):
                    path = path.replace(f"{{{name}}}", f"{{{rpc.input_type.fields_by_name[name].json_name}}}")
                routes.append(Route(
                    service=service,
                    rpc=rpc,
                    http_method=options_pb2.HttpMethod.Name(option.method).removeprefix(_METHOD_PREFIX),
                    path=path,
                    status=option.success_status or 200,
                    allows_unregistered=option.auth == options_pb2.AUTH_POLICY_SUBJECT,
                    requires_idempotency_key=option.idempotency_key_required,
                ))
    # Literal segments win over parameters, whatever the declaration order.
    return tuple(sorted(routes, key=lambda r: [(s.startswith("{"), s) for s in r.path.split("/")]))
