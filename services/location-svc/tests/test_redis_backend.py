"""Against the Redis of ``node scripts/test/run.mjs --with redis services/location-svc``, which has the
users and limits of Compose. Skipped without it."""
from __future__ import annotations

import os

import pytest
from redis.exceptions import AuthenticationError, NoPermissionError
from redis.exceptions import ConnectionError as RedisConnectionError

from location_svc.redis_client import RedisSettings

pytestmark = pytest.mark.skipif("CIRCLEUP_TEST_REDIS_HOST" not in os.environ, reason="needs --with redis")


@pytest.fixture
def settings():
    """``settings("location-svc")``: what Compose gives this workload."""
    files = os.environ.get("CIRCLEUP_TEST_BACKEND_FILES", "")

    def of(user: str, **change: str) -> RedisSettings:
        return RedisSettings.from_env({
            "CIRCLEUP_REDIS_HOST": os.environ["CIRCLEUP_TEST_REDIS_HOST"], "CIRCLEUP_REDIS_USER": user,
            "CIRCLEUP_REDIS_PASSWORD_FILE": f"{files}/{user.replace('-', '_')}_redis_password",
            "CIRCLEUP_REDIS_CA_FILE": f"{files}/ca.crt", **change})

    return of


async def test_each_workload_does_its_own_part_only(settings):
    service, worker = settings("location-svc").client(), settings("location-worker").client()
    async with service, worker:
        entry = await service.xadd("loc:ingest", {"sample": "synthetic"})
        with pytest.raises(NoPermissionError):
            await service.xrange("loc:ingest")
        await worker.xgroup_create("loc:ingest", "test", id="0")
        [[_, [(received, _)]]] = await worker.xreadgroup("test", "one", {"loc:ingest": ">"})
        assert received == entry
        with pytest.raises(NoPermissionError):
            await worker.xadd("loc:ingest", {"sample": "forged"})
        with pytest.raises(NoPermissionError):
            await service.get("session:somebody")


async def test_a_wrong_password_or_authority_is_refused(settings, tmp_path, pki):
    (tmp_path / "wrong").write_text("wrong")
    for change, error in ({"CIRCLEUP_REDIS_PASSWORD_FILE": str(tmp_path / "wrong")}, AuthenticationError), (
            {"CIRCLEUP_REDIS_CA_FILE": str(pki["location-svc"] / "ca.crt")}, RedisConnectionError):
        async with settings("location-svc", **change).client() as client:
            with pytest.raises(error):
                await client.ping()
