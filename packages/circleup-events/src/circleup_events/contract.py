"""Event types and broker topology, read from the ``event`` option in events.proto."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from circleup.common.v1 import events_pb2, options_pb2

VHOST = "circleup"
EXCHANGE = "circleup.domain.v1"
DEAD_EXCHANGE = "circleup.dead.v1"
#: Redeliveries by the broker before it gives up. Retries inside the consumer do not count.
DELIVERY_LIMIT = 20


@dataclass(frozen=True)
class EventType:
    #: Field name in DomainEvent, for example account_deleted.
    name: str
    message: str
    routing_key: str
    producers: frozenset[str]
    consumers: frozenset[str]

    def queue(self, service: str) -> str:
        return f"{service}.{self.routing_key}"


def _load() -> dict[str, EventType]:
    types = {}
    for field in events_pb2.DomainEvent.DESCRIPTOR.oneofs_by_name["payload"].fields:
        payload: Any = field.message_type
        route = payload.GetOptions().Extensions[options_pb2.event]
        types[field.name] = EventType(field.name, payload.name, route.routing_key,
                                      frozenset(route.producers), frozenset(route.consumers))
    return types


EVENT_TYPES = _load()


def event_type(event: events_pb2.DomainEvent) -> EventType | None:
    return EVENT_TYPES.get(event.WhichOneof("payload") or "")


def _only(names: list[str]) -> str:
    """A RabbitMQ permission pattern that matches exactly these names, or nothing."""
    return f"^({'|'.join(n.replace('.', r'\.') for n in sorted(names))})$" if names else "^$"


def topology() -> dict[str, Any]:
    """RabbitMQ definitions without passwords. Services cannot declare anything themselves."""
    services = sorted(set().union(*(t.producers | t.consumers for t in EVENT_TYPES.values())))
    published = {s: [t.routing_key for t in EVENT_TYPES.values() if s in t.producers] for s in services}
    queues = {s: [t.queue(s) for t in EVENT_TYPES.values() if s in t.consumers] for s in services}
    exchange = {"vhost": VHOST, "durable": True, "auto_delete": False, "internal": False, "arguments": {}}
    declared, bindings = [], []
    for kind in EVENT_TYPES.values():
        for service in sorted(kind.consumers):
            queue = kind.queue(service)
            declared += [
                {"name": queue, "vhost": VHOST, "durable": True, "auto_delete": False, "arguments": {
                    "x-queue-type": "quorum", "x-delivery-limit": DELIVERY_LIMIT, "x-overflow": "reject-publish",
                    "x-dead-letter-exchange": DEAD_EXCHANGE, "x-dead-letter-routing-key": queue,
                    "x-dead-letter-strategy": "at-least-once"}},
                {"name": f"{queue}.dead", "vhost": VHOST, "durable": True, "auto_delete": False,
                 "arguments": {"x-queue-type": "quorum"}},
            ]
            bindings += [
                {"source": source, "vhost": VHOST, "destination": destination, "destination_type": "queue",
                 "routing_key": key, "arguments": {}}
                for source, destination, key in ((EXCHANGE, queue, kind.routing_key), (DEAD_EXCHANGE, f"{queue}.dead", queue))]
    return {
        "vhosts": [{"name": VHOST}],
        "users": [{"name": s, "tags": []} for s in services],
        "permissions": [{"user": s, "vhost": VHOST, "configure": "^$", "write": _only([EXCHANGE] if published[s] else []),
                         "read": _only(queues[s])} for s in services],
        "topic_permissions": [{"user": s, "vhost": VHOST, "exchange": EXCHANGE, "write": _only(published[s]), "read": "^$"}
                              for s in services],
        "exchanges": [{"name": EXCHANGE, "type": "topic", **exchange}, {"name": DEAD_EXCHANGE, "type": "direct", **exchange}],
        "queues": declared,
        "bindings": bindings,
    }
