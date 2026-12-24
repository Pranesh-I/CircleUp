"""A fake of the Identity contract, served over real mTLS until the Identity track is merged."""
from __future__ import annotations

import hashlib
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field

from circleup.identity.v1 import identity_pb2 as i
from circleup.identity.v1 import identity_pb2_grpc
from circleup_grpc import InvalidArgument, NotFound, PermissionDenied, Unavailable, current_actor


@dataclass
class Person:
    age: int = 30
    status: int = i.ACCOUNT_STATUS_ACTIVE
    verified: bool = True
    region: str = "IN"
    #: Organization ID to (region, role).
    organizations: dict[str, tuple[str, int]] = field(default_factory=dict)
    name: str = ""
    platform_admin: bool = False
    #: Verified addresses.
    contacts: tuple[str, ...] = ()


def reference(address: str) -> bytes:
    """Stands for Identity's keyed hash: 32 bytes, the same for the same address."""
    return hashlib.sha256(f"key only Identity has:{address}".encode()).digest()



class FakeIdentity(identity_pb2_grpc.IdentityServiceServicer):
    def __init__(self) -> None:
        self.people: dict[str, Person] = {}
        self.down = False
        self.calls: list[str] = []
        #: Runs once, after the next age check: something that changes at that moment.
        self.meanwhile: Callable[[], Awaitable[None]] | None = None
        #: The same for the next batch of checks.
        self.meanwhile_batch: Callable[[], Awaitable[None]] | None = None

    def _answer(self, request: i.CheckEligibilityRequest) -> i.CheckEligibilityResponse:
        person = self.people[request.account_id]
        low = request.minimum_age if request.HasField("minimum_age") else 0
        high = request.maximum_age if request.HasField("maximum_age") else 999
        return i.CheckEligibilityResponse(
            age_eligible=low <= person.age <= high, contact_verified=person.verified, status=person.status,
            age_assurance=i.AGE_ASSURANCE_SELF_DECLARED, region=person.region,
            platform_role=i.PLATFORM_ROLE_ADMIN if person.platform_admin else i.PLATFORM_ROLE_NONE,
            organizations=[i.OrganizationMembership(organization_id=o, role=role, region=region)
                           for o, (region, role) in person.organizations.items()])

    def _enter(self, method: str) -> None:
        self.calls.append(method)
        if self.down:
            raise Unavailable("down")

    async def CheckEligibility(self, request, context):
        self._enter("CheckEligibility")
        if request.account_id not in self.people:
            raise NotFound("No such account")
        answer = self._answer(request)
        if self.meanwhile and request.HasField("minimum_age"):
            action, self.meanwhile = self.meanwhile, None
            await action()
        return answer

    async def CheckEligibilityBatch(self, request, context):
        self._enter("CheckEligibilityBatch")
        assert len(request.checks) <= 500
        if self.meanwhile_batch:
            action, self.meanwhile_batch = self.meanwhile_batch, None
            await action()
        return i.CheckEligibilityBatchResponse(results=[
            self._answer(c) if c.account_id in self.people else i.CheckEligibilityResponse() for c in request.checks])

    def _caller(self) -> Person:
        person = self.people[current_actor().account_id]
        if person.status != i.ACCOUNT_STATUS_ACTIVE:
            raise PermissionDenied("This account is not active", reason="ACCOUNT_NOT_ACTIVE")
        return person

    async def GetContactReference(self, request, context):
        self._enter("GetContactReference")
        self._caller()
        if (request.kind == i.CONTACT_KIND_EMAIL) != ("@" in request.address):
            raise InvalidArgument("Not an address")
        return i.GetContactReferenceResponse(reference=reference(request.address))

    async def GetMyContactReferences(self, request, context):
        self._enter("GetMyContactReferences")
        return i.GetMyContactReferencesResponse(references=[reference(a) for a in self._caller().contacts])

    async def GetProfilesForService(self, request, context):
        self._enter("GetProfilesForService")
        return i.GetProfilesForServiceResponse(profiles=[
            i.Profile(account_id=a, display_name=self.people[a].name) for a in request.account_ids if a in self.people])
