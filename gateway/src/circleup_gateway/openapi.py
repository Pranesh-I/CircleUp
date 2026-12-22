"""Build the public OpenAPI document from the route table.

JSON follows the standard protobuf mapping: camelCase names, enum values as
names, timestamps as RFC 3339 strings and 64-bit integers as strings.
"""
from __future__ import annotations

from collections.abc import Iterable, Mapping
from typing import Any

from google.protobuf.descriptor import Descriptor, EnumDescriptor, FieldDescriptor

from .routes import Route

_TIMESTAMP = "google.protobuf.Timestamp"
_SCALARS: dict[int, dict[str, Any]] = {
    FieldDescriptor.TYPE_STRING: {"type": "string"},
    FieldDescriptor.TYPE_BOOL: {"type": "boolean"},
    FieldDescriptor.TYPE_INT32: {"type": "integer", "format": "int32"},
    FieldDescriptor.TYPE_INT64: {"type": "string", "format": "int64"},
    FieldDescriptor.TYPE_DOUBLE: {"type": "number", "format": "double"},
    FieldDescriptor.TYPE_FLOAT: {"type": "number", "format": "float"},
}
_REQUEST_ID_HEADER = {"X-Request-ID": {"$ref": "#/components/headers/RequestId"}}


class _Builder:
    def __init__(self, comments: Mapping[str, str]) -> None:
        self.comments = comments
        self.schemas: dict[str, Any] = {}
        self.owners: dict[str, str] = {}
        self.request_messages: set[str] = set()

    def ref(self, descriptor: Descriptor | EnumDescriptor) -> dict[str, str]:
        name = descriptor.name
        if self.owners.setdefault(name, descriptor.full_name) != descriptor.full_name:
            raise ValueError(f"schema name {name} is used by two packages; rename one message")
        if name not in self.schemas:
            self.schemas[name] = {}
            self.schemas[name] = (
                {"type": "string", "enum": [v.name for v in descriptor.values]}
                if isinstance(descriptor, EnumDescriptor)
                else self.object(descriptor.fields, required=descriptor.full_name not in self.request_messages))
        return {"$ref": f"#/components/schemas/{name}"}

    def field(self, field: FieldDescriptor) -> dict[str, Any]:
        message = field.message_type
        if message is not None and message.GetOptions().map_entry:
            return {"type": "object", "additionalProperties": self.field(message.fields_by_name["value"])}
        if message is not None and message.full_name == _TIMESTAMP:
            schema: dict[str, Any] = {"type": "string", "format": "date-time"}
        elif message is not None:
            schema = self.ref(message)
        elif field.enum_type is not None:
            schema = self.ref(field.enum_type)
        else:
            schema = dict(_SCALARS[field.type])
        if field.is_repeated:
            schema = {"type": "array", "items": schema}
        comment = self.comments.get(field.full_name)
        if comment:
            # OpenAPI 3.0 ignores siblings of $ref, so wrap it.
            schema = {"allOf": [schema], "description": comment} if "$ref" in schema else {**schema, "description": comment}
        return schema

    def object(self, fields: Iterable[FieldDescriptor], *, required: bool) -> dict[str, Any]:
        fields = list(fields)
        schema: dict[str, Any] = {"type": "object", "properties": {f.json_name: self.field(f) for f in fields}}
        # Responses always include fields without presence, even at their default.
        always = [f.json_name for f in fields if not f.has_presence]
        if required and always:
            schema["required"] = always
        return schema

    def mark_request(self, descriptor: Descriptor) -> None:
        if descriptor.full_name not in self.request_messages:
            self.request_messages.add(descriptor.full_name)
            for field in descriptor.fields:
                if field.message_type:
                    self.mark_request(field.message_type)


def build_openapi(routes: Iterable[Route], comments: Mapping[str, str] | None = None) -> dict[str, Any]:
    routes = list(routes)
    build = _Builder(comments or {})
    for route in routes:
        build.mark_request(route.rpc.input_type)
    paths: dict[str, Any] = {}
    for route in routes:
        parameters: list[dict[str, Any]] = [
            {"name": n, "in": "path", "required": True, "schema": build.field(f)} for n, f in route.path_fields.items()]
        operation: dict[str, Any] = {"operationId": route.operation_id, "tags": [route.domain]}
        comment = build.comments.get(route.rpc.full_name)
        if comment:
            operation["description"] = comment
        if route.has_body:
            name = f"{route.rpc.name}Body"
            build.schemas[name] = build.object(route.free_fields.values(), required=False)
            operation["requestBody"] = {"required": True, "content": {
                "application/json": {"schema": {"$ref": f"#/components/schemas/{name}"}}}}
        elif route.http_method in ("GET", "DELETE"):
            parameters += [{"name": n, "in": "query", "schema": build.field(f)} for n, f in route.free_fields.items()]
        parameters.append({"$ref": "#/components/parameters/RequestId"})
        if route.http_method != "GET":
            name = "RequiredIdempotencyKey" if route.requires_idempotency_key else "IdempotencyKey"
            parameters.append({"$ref": f"#/components/parameters/{name}"})
        operation["parameters"] = parameters
        operation["responses"] = {
            str(route.status): {"description": "Success", "headers": _REQUEST_ID_HEADER, "content": {
                "application/json": {"schema": build.ref(route.rpc.output_type)}}},
            "default": {"$ref": "#/components/responses/Error"},
        }
        paths.setdefault(route.path, {})[route.http_method.lower()] = operation
    build.schemas["ErrorResponse"] = {"type": "object", "required": ["error"], "properties": {"error": {
        "type": "object", "required": ["code", "reason", "message", "requestId"], "properties": {
            "code": {"type": "string", "description": "gRPC status name, for example NOT_FOUND."},
            "reason": {"type": "string", "description": "ErrorReason name without its prefix, for example GROUP_FULL. "
                                                        "New reasons may be added."},
            "message": {"type": "string"},
            "requestId": {"type": "string"}}}}}
    key_help = "Reuse the same key when retrying the same operation."
    request_id = {"type": "string", "pattern": "^[A-Za-z0-9._-]{1,128}$"}
    return {
        "openapi": "3.0.3",
        "info": {"title": "CircleUp API", "version": "1.0.0",
                 "description": "Generated from proto/. Do not edit. 64-bit integers are strings; amounts are integer "
                                "minor units."},
        "servers": [{"url": "/"}],
        "security": [{"bearerAuth": []}],
        "tags": [{"name": d} for d in sorted({r.domain for r in routes})],
        "paths": dict(sorted(paths.items())),
        "components": {
            "securitySchemes": {"bearerAuth": {"type": "http", "scheme": "bearer"}},
            "parameters": {
                "RequestId": {"name": "X-Request-ID", "in": "header", "schema": request_id,
                              "description": "Optional. An invalid value is replaced."},
                "IdempotencyKey": {"name": "Idempotency-Key", "in": "header", "schema": request_id,
                                   "description": key_help},
                "RequiredIdempotencyKey": {
                    "name": "Idempotency-Key", "in": "header", "required": True, "schema": request_id,
                    "description": f"Required. {key_help} The same key with a different request fails with 409 "
                                   "IDEMPOTENCY_KEY_REUSED."}},
            "headers": {"RequestId": {"schema": request_id, "description": "Identifies this request in logs."}},
            "responses": {"Error": {"description": "Failure", "headers": _REQUEST_ID_HEADER, "content": {
                "application/json": {"schema": {"$ref": "#/components/schemas/ErrorResponse"}}}}},
            "schemas": dict(sorted(build.schemas.items())),
        },
    }
