"""Which invitations are meant for me, without Group learning anybody's addresses (for CU-054).

A reference is an HMAC of an address under a key that only Identity has. Group stores it with an invitation and
compares it with the references of the signed user. See docs/identity.md, "Contact references".
"""
from __future__ import annotations

import hashlib
import hmac

from sqlalchemy import select

from circleup.identity.v1 import identity_pb2 as pb
from circleup_grpc import Unavailable

from . import rules, store
from .models import Contact


def _reference(key: bytes, kind: str, address: str) -> bytes:
    if not key:
        raise Unavailable("Contacts cannot be compared at the moment")
    # The first part keeps this key's other uses, if any come, apart from this one.
    return hmac.digest(key, f"group-invitation:{kind}:{address}".encode(), hashlib.sha256)


async def get_contact_reference(self, request: pb.GetContactReferenceRequest, context) -> pb.GetContactReferenceResponse:
    rt = self.runtime
    async with rt.sessions() as session:
        await store.caller(session)
    # The address is not looked up, so neither the answer nor its timing tells whether somebody has it.
    kind = store.name_of(store.KIND, request.kind, "contact kind")
    return pb.GetContactReferenceResponse(
        reference=_reference(rt.settings.contact_reference_key, kind, rules.address(kind, request.address)))


async def get_my_contact_references(self, request: pb.GetMyContactReferencesRequest,
                                     context) -> pb.GetMyContactReferencesResponse:
    rt = self.runtime
    async with rt.sessions() as session:
        account = await store.caller(session)
        contacts = await session.execute(select(Contact.kind, Contact.address).where(
            Contact.account_id == account.id, Contact.verified_time.is_not(None)))
        return pb.GetMyContactReferencesResponse(
            references=sorted(_reference(rt.settings.contact_reference_key, kind, address) for kind, address in contacts))
