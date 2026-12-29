"""CU-227: how much one person may ask for."""
from __future__ import annotations

import pytest

from circleup_gateway import limits
from circleup_gateway.config import GatewaySettings
from circleup_gateway.errors import ApiError
from circleup_gateway.limits import RequestLimits
from circleup_grpc import ConfigurationError


class Clock:
    now = 0.0

    def __call__(self) -> float:
        return self.now


def allowed(limit: RequestLimits, person: str, tries: int) -> int:
    done = 0
    for _ in range(tries):
        try:
            limit.count(person)
            done += 1
        except ApiError as error:
            assert (error.status, error.reason) == (429, "RESOURCE_EXHAUSTED") and error.retry_after >= 1
    return done


def test_half_a_minute_at_once_and_then_steadily():
    clock = Clock()
    limit = RequestLimits(600, clock=clock)
    assert allowed(limit, "a", 1000) == 300
    clock.now += 1
    assert allowed(limit, "a", 1000) == 10, "being refused costs nothing"
    clock.now += 3600
    assert allowed(limit, "a", 1000) == 300, "a long pause saves nothing up"


def test_one_person_does_not_use_up_what_others_have():
    limit = RequestLimits(60, clock=Clock())
    assert (allowed(limit, "a", 100), allowed(limit, "b", 5)) == (30, 5)


def test_full_buckets_are_forgotten_and_empty_ones_are_not(monkeypatch):
    monkeypatch.setattr(limits, "TIDY_AT", 100)
    clock = Clock()
    limit = RequestLimits(60, clock=clock)
    allowed(limit, "busy", 30)
    for n in range(99):
        limit.count(f"p{n}")
    clock.now += 2
    allowed(limit, "one more", 1)
    allowed(limit, "and another", 1)
    assert len(limit._buckets) < 10 and allowed(limit, "busy", 30) == 2


async def test_too_many_requests_are_refused_before_they_reach_a_service(app, client, group):
    app.state.limits = RequestLimits(60, clock=Clock())
    answers = [await client.get("/v1/groups/g1") for _ in range(31)]
    assert [a.status_code for a in answers] == [200] * 30 + [429]
    assert answers[-1].json()["error"]["reason"] == "RESOURCE_EXHAUSTED" and answers[-1].headers["retry-after"] == "1"
    assert len(group.seen) == 30
    assert (await client.get("/v1/groups/g1", headers={"Authorization": "Bearer wrong"})).status_code == 401
    assert (await client.get("/healthz")).status_code == 200


def test_the_limit_can_be_set():
    assert GatewaySettings.from_env({"CIRCLEUP_GATEWAY_REQUESTS_PER_MINUTE": "1200"}).requests_per_minute == 1200
    for wrong in ("many", "1"):
        with pytest.raises(ConfigurationError):
            GatewaySettings.from_env({"CIRCLEUP_GATEWAY_REQUESTS_PER_MINUTE": wrong})
