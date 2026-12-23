"""First steps that no signed-in user can do yet: `python -m identity_svc.operator`.

    create-organization --name "Pilot" --region IN
    invite --organization <id> --email ann@example.com
    grant-platform-admin --account <id>

``invite`` prints the invitation token once. Whoever has it and signs in with that
verified address can register, so hand it over privately. Runs inside the service's
container, with its database role; it is not reachable over the network.
"""
from __future__ import annotations

import argparse
import asyncio
import datetime as dt

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from circleup_db import DatabaseSettings, create_engine, session_factory
from circleup_grpc import ServiceError

from . import invitations, rules
from .config import IdentitySettings
from .models import Account, Organization


async def execute(args: argparse.Namespace, sessions: async_sessionmaker[AsyncSession], settings: IdentitySettings) -> str:
    async with sessions.begin() as session:
        if args.command == "create-organization":
            organization = Organization(name=rules.label(args.name, "name"), region=rules.region(args.region))
            session.add(organization)
            await session.flush()
            return f"organization {organization.id}"
        if args.command == "invite":
            key = rules.identifier(args.organization)
            found = await session.get(Organization, key, with_for_update=True) if key else None
            if found is None:
                raise SystemExit("organization not found")
            invitation, token = await invitations.issue(session, found, "EMAIL", rules.address("EMAIL", args.email),
                                                        dt.datetime.now(dt.timezone.utc), settings.invitation_lifetime, None)
            return f"invitation {invitation.id} expires {invitation.expire_time:%Y-%m-%d %H:%M} UTC\ntoken {token}"
        key = rules.identifier(args.account)
        account = await session.get(Account, key, with_for_update=True) if key else None
        if account is None or account.status != "ACTIVE":
            raise SystemExit("no active account with this ID")
        account.platform_admin = True
        return f"account {account.id} is now a platform administrator"


def parser() -> argparse.ArgumentParser:
    result = argparse.ArgumentParser(prog="identity_svc.operator")
    commands = result.add_subparsers(dest="command", required=True)
    create = commands.add_parser("create-organization")
    create.add_argument("--name", required=True)
    create.add_argument("--region", required=True)
    invite = commands.add_parser("invite")
    invite.add_argument("--organization", required=True)
    invite.add_argument("--email", required=True)
    commands.add_parser("grant-platform-admin").add_argument("--account", required=True)
    return result


async def _main(args: argparse.Namespace) -> str:
    engine = create_engine(DatabaseSettings.from_env())
    try:
        return await execute(args, session_factory(engine), IdentitySettings.from_env())
    except ServiceError as error:
        raise SystemExit(error.message) from None
    finally:
        await engine.dispose()


if __name__ == "__main__":
    print(asyncio.run(_main(parser().parse_args())))
