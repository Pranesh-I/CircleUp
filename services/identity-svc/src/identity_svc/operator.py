"""First steps that no signed-in user can do yet: `python -m identity_svc.operator`.

    create-organization --name "Pilot" --region IN
    invite --organization <id> --email ann@example.com
    grant-platform-admin --account <id>

What this service may not do itself after somebody deleted their account:

    deletions
    confirm-sign-in-deleted --account <id>

``deletions`` lists the unfinished ones with the ID of the sign-in. Delete that user at Cognito first, then confirm it.

``invite`` prints the invitation token once. Whoever has it and signs in with that
verified address can register, so hand it over privately. Runs inside the service's
container, with its database role; it is not reachable over the network.
"""
from __future__ import annotations

import argparse
import asyncio
import datetime as dt

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from circleup_db import DatabaseSettings, create_engine, session_factory
from circleup_grpc import ServiceError

from . import invitations, rules
from .config import IdentitySettings
from .deletion import Deletions
from .models import Account, Deletion, Organization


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
        if args.command == "deletions":
            return await _deletions(session)
        if args.command == "confirm-sign-in-deleted":
            return await _confirm(session, args.account)
        key = rules.identifier(args.account)
        account = await session.get(Account, key, with_for_update=True) if key else None
        if account is None or account.status != "ACTIVE":
            raise SystemExit("no active account with this ID")
        account.platform_admin = True
        return f"account {account.id} is now a platform administrator"


async def _deletions(session: AsyncSession) -> str:
    rows = (await session.execute(select(Deletion, Account.subject).join(Account).where(
        Deletion.complete_time.is_(None)).order_by(Deletion.erase_due_time))).all()
    lines = []
    for found, subject in rows:
        missing = await Deletions().missing(session, found)
        lines.append(f"account {found.account_id} due {found.erase_due_time:%Y-%m-%d} sign-in {subject or 'deleted'} "
                     f"waits for {', '.join(missing) or 'no service'}")
    return "\n".join(lines) or "no unfinished deletions"


async def _confirm(session: AsyncSession, text: str) -> str:
    key = rules.identifier(text)
    found = await session.scalar(select(Deletion).where(Deletion.account_id == key).with_for_update()) if key else None
    if found is None:
        raise SystemExit("this account was not deleted")
    account = await session.get_one(Account, found.account_id, with_for_update=True)
    account.subject = None
    await session.flush()
    finished = await Deletions().finish(session, found)
    return f"deletion of {account.id} is " + ("complete" if finished else "waiting for the services")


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
    commands.add_parser("deletions")
    commands.add_parser("confirm-sign-in-deleted").add_argument("--account", required=True)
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
