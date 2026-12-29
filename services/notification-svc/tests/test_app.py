"""The process wiring: settings, lifetime of the connections, running jobs and configuration errors."""
from __future__ import annotations

import asyncio
import uuid

import pytest
from sqlalchemy import select

from circleup.notification.v1 import notification_pb2 as m
from circleup_grpc.context import actor_var
from notification_svc import __main__ as main
from notification_svc import app
from notification_svc.models import Notification
from notification_svc.providers import Providers
from notification_svc.service import NotificationService


@pytest.fixture
def environment(monkeypatch, tmp_path, database, pki):
    password = tmp_path / "password"
    password.write_text(database.app.password)
    for name, value in {
        "CIRCLEUP_SERVICE_NAME": "notification-svc", "CIRCLEUP_TLS_DIR": str(pki["notification-svc"]),
        "CIRCLEUP_DB_HOST": database.app.host, "CIRCLEUP_DB_NAME": database.app.name, "CIRCLEUP_DB_USER": database.app.user,
        "CIRCLEUP_DB_SCHEMA": "notification_svc", "CIRCLEUP_DB_PASSWORD_FILE": str(password),
        "CIRCLEUP_BROKER_HOST": "127.0.0.1", "CIRCLEUP_BROKER_PASSWORD_FILE": str(password),
    }.items():
        monkeypatch.setenv(name, value)
    return monkeypatch


async def test_an_accepted_notification_survives_a_restart(environment):
    """No broker, no Group, no Identity and no provider: only the database answers. The first process stops at once."""
    account = str(uuid.uuid4())
    first = app.Application()
    async with first.lifespan():
        assert first._dependencies.providers == Providers()
        async with first._dependencies.sessions() as session:
            engine = (await session.connection()).sync_connection.engine
            assert engine.hide_parameters, "a logged database error would show addresses"
        token = actor_var.set(None)
        await NotificationService(first._dependencies).SendNotification(m.SendNotificationRequest(
            deduplication_id=uuid.uuid4().hex, account_ids=[account], kind=m.NOTIFICATION_KIND_ACCOUNT_NOTICE), None)
        actor_var.reset(token)
    assert first._dependencies is None
    second = app.Application()
    async with second.lifespan():
        async with asyncio.timeout(30):
            while True:
                async with second._dependencies.sessions() as session:
                    if await session.scalar(select(Notification.state).where(Notification.account_id == account)) == "DELIVERED":
                        break
                await asyncio.sleep(0.2)


@pytest.mark.parametrize("name", ["CIRCLEUP_DB_HOST", "CIRCLEUP_BROKER_HOST"])
def test_bad_settings_stop_the_process_with_one_line(environment, capsys, name):
    environment.setenv(name, "")
    with pytest.raises(SystemExit) as info:
        main.main()
    error = capsys.readouterr().err
    assert info.value.code == 2 and f"{name} is required" in error and "Traceback" not in error
