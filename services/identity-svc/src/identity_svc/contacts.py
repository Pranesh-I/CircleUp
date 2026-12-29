"""Adding and verifying further contacts (CU-024)."""
from __future__ import annotations

import datetime as dt
import hmac
import secrets

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from circleup.identity.v1 import identity_pb2 as pb
from circleup.notification.v1 import notification_pb2
from circleup_grpc import AlreadyExists, FailedPrecondition, NotFound, ResourceExhausted

from . import rules, store
from .models import Contact

MAX_ATTEMPTS = 5
MAX_UNVERIFIED = 5
RESEND_AFTER = dt.timedelta(seconds=60)


async def start_contact_verification(self, request: pb.StartContactVerificationRequest,
                                     context) -> pb.StartContactVerificationResponse:
    rt = self.runtime
    kind = store.name_of(store.KIND, request.kind, "contact kind")
    address = rules.address(kind, request.address)
    now = rt.now()
    async with rt.sessions.begin() as session:
        account = await store.caller(session, lock=True)  # serializes the limits below
        contact = await session.scalar(select(Contact).where(
            Contact.account_id == account.id, Contact.kind == kind, Contact.address == address))
        if contact is None:
            unverified = await session.scalar(select(func.count()).select_from(Contact).where(
                Contact.account_id == account.id, Contact.verified_time.is_(None)))
            if (unverified or 0) >= MAX_UNVERIFIED:
                raise ResourceExhausted("Too many contacts are waiting for verification")
            contact = Contact(account_id=account.id, kind=kind, address=address, code_attempts=0)
            session.add(contact)
        elif contact.verified_time:
            raise AlreadyExists("This contact is already verified")
        elif contact.code_send_time and now - contact.code_send_time < RESEND_AFTER:
            raise ResourceExhausted("Wait a minute before asking for another code")
        await session.flush()
        code = f"{secrets.randbelow(10**6):06d}"
        contact.code_hash = rules.digest(f"{contact.id}:{code}")
        contact.code_send_time, contact.code_expire_time, contact.code_attempts = now, now + rt.settings.code_lifetime, 0
        # Whether the address belongs to somebody else is not revealed here, only to whoever can read the code.
        await rt.messages.send(notification_pb2.NOTIFICATION_KIND_CONTACT_VERIFICATION, kind, address,
                               f"contact:{contact.id}:{int(now.timestamp())}", {"code": code}, contact.code_expire_time)
        reply = pb.StartContactVerificationResponse(contact=store.contact_message(contact))
        reply.code_expire_time.FromDatetime(contact.code_expire_time)
    return reply


async def confirm_contact_verification(self, request: pb.ConfirmContactVerificationRequest,
                                       context) -> pb.ConfirmContactVerificationResponse:
    rt = self.runtime
    key = rules.identifier(request.contact_id)
    try:
        async with rt.sessions.begin() as session:
            account = await store.caller(session)
            contact = await session.scalar(select(Contact).where(Contact.id == key, Contact.account_id == account.id)
                                           .with_for_update()) if key else None
            if contact is None:
                raise NotFound("Contact not found")
            if contact.verified_time is None:
                usable = (contact.code_hash is not None and contact.code_expire_time is not None
                          and rt.now() < contact.code_expire_time and contact.code_attempts < MAX_ATTEMPTS)
                contact.code_attempts += 1
                if usable and hmac.compare_digest(contact.code_hash or b"", rules.digest(f"{contact.id}:{request.code}")):
                    contact.verified_time, contact.code_hash = rt.now(), None
            verified, message = contact.verified_time is not None, store.contact_message(contact)
    except IntegrityError:
        raise AlreadyExists("This contact belongs to another account") from None
    if not verified:  # after the commit, so that the attempt counts
        raise FailedPrecondition("The code is wrong or has expired", reason="CONTACT_NOT_VERIFIED")
    return pb.ConfirmContactVerificationResponse(contact=message)
