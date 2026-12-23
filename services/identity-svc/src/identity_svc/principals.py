"""Who somebody is right now (CU-024, CU-028): principals, eligibility and names for services."""
from __future__ import annotations

from collections.abc import Sequence

from sqlalchemy import select

from circleup.identity.v1 import identity_pb2 as pb
from circleup_grpc import InvalidArgument, Unauthenticated

from . import rules, store
from .models import Account, Contact

MAX_BATCH = 500


async def resolve_principal(self, request: pb.ResolvePrincipalRequest, context) -> pb.ResolvePrincipalResponse:
    rt = self.runtime
    sign_in = await rt.tokens.verify(request.access_token)
    principal = pb.Principal(subject=sign_in.subject)
    async with rt.sessions() as session:
        account = await session.scalar(select(Account).where(Account.subject == sign_in.subject))
        if account is not None:
            if account.sessions_valid_after and sign_in.time < account.sessions_valid_after:
                raise Unauthenticated("This session was signed out")
            principal.account_id, principal.status = str(account.id), store.STATUS[account.status]
            principal.platform_role = store.platform_role(account)
            principal.organizations.extend((await store.memberships(session, [account.id]))[account.id])
    reply = pb.ResolvePrincipalResponse(principal=principal)
    if account is None:
        contacts = await rt.tokens.verified_contacts(request.access_token, sign_in.subject)
        reply.signed_principal = rt.signer.sign("", sign_in.subject, contacts)
    elif account.status == "ACTIVE":
        reply.signed_principal = rt.signer.sign(principal.account_id, sign_in.subject)
    return reply


async def _check(self, checks: Sequence[pb.CheckEligibilityRequest]) -> list[pb.CheckEligibilityResponse]:
    """An unknown account gets the empty answer: no status, not eligible, no rights."""
    keys = [rules.identifier(c.account_id) for c in checks]
    wanted = {k for k in keys if k}
    async with self.runtime.sessions() as session:
        # Columns, not entities: Group asks about 500 accounts and waits one second for its whole decision.
        accounts = {a.id: a for a in await session.execute(
            select(Account.id, Account.date_of_birth, Account.status, Account.platform_admin, Account.region,
                   Account.sessions_valid_after).where(store.among(Account.id, wanted)))}
        verified = set(await session.scalars(
            select(Contact.account_id).where(store.among(Contact.account_id, wanted), Contact.verified_time.is_not(None))))
        organizations = await store.memberships(session, wanted)
    today, results = self.runtime.now().date(), []
    for key, check in zip(keys, checks, strict=True):
        account = accounts.get(key) if key else None
        if account is None:
            results.append(pb.CheckEligibilityResponse())
            continue
        result = pb.CheckEligibilityResponse(
            age_eligible=rules.age_allowed(account.date_of_birth, today,
                                           check.minimum_age if check.HasField("minimum_age") else None,
                                           check.maximum_age if check.HasField("maximum_age") else None),
            contact_verified=account.id in verified, status=store.STATUS[account.status],
            age_assurance=pb.AGE_ASSURANCE_SELF_DECLARED, organizations=organizations[account.id],
            platform_role=store.platform_role(account), region=account.region)
        if account.sessions_valid_after:
            result.sessions_valid_after.FromDatetime(account.sessions_valid_after)
        results.append(result)
    return results


async def check_eligibility(self, request: pb.CheckEligibilityRequest, context) -> pb.CheckEligibilityResponse:
    return (await _check(self, [request]))[0]


async def check_eligibility_batch(self, request: pb.CheckEligibilityBatchRequest, context) -> pb.CheckEligibilityBatchResponse:
    _limit(request.checks)
    return pb.CheckEligibilityBatchResponse(results=await _check(self, request.checks))


def _limit(items: Sequence[object], limit: int = MAX_BATCH) -> None:
    if len(items) > limit:
        raise InvalidArgument(f"At most {limit} accounts can be asked for at once")


async def get_profiles_for_service(self, request: pb.GetProfilesForServiceRequest, context) -> pb.GetProfilesForServiceResponse:
    _limit(request.account_ids)
    keys = {k for k in map(rules.identifier, request.account_ids) if k}
    async with self.runtime.sessions() as session:
        accounts = await session.scalars(select(Account).where(Account.id.in_(keys), Account.status != "DELETED"))
        return pb.GetProfilesForServiceResponse(profiles=[store.profile(a, avatar=False) for a in accounts])


async def get_delivery_contacts(self, request: pb.GetDeliveryContactsRequest, context) -> pb.GetDeliveryContactsResponse:
    _limit(request.account_ids)
    keys = {k for k in map(rules.identifier, request.account_ids) if k}
    async with self.runtime.sessions() as session:
        contacts = await session.scalars(
            select(Contact).join(Account)
            .where(Account.id.in_(keys), Account.status == "ACTIVE", Contact.verified_time.is_not(None))
            .order_by(Contact.create_time, Contact.id))
        return pb.GetDeliveryContactsResponse(contacts=[
            pb.DeliveryContact(account_id=str(c.account_id), kind=store.KIND[c.kind], address=c.address) for c in contacts])
