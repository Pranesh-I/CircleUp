"""IdentityService RPC handlers. The contract is proto/circleup/identity/v1/identity.proto.

Each method is a function in the module of its subject. Methods that are not listed
return UNIMPLEMENTED: ``DeleteMyAccount`` needs the erasure reports of all services.
"""
from __future__ import annotations

from circleup.identity.v1 import identity_pb2_grpc
from circleup_grpc import Unavailable

from . import contact_references, contacts, invitations, organizations, principals, profiles, registration
from .runtime import Runtime


class IdentityService(identity_pb2_grpc.IdentityServiceServicer):
    def __init__(self, runtime: Runtime | None = None) -> None:
        self._runtime = runtime

    @property
    def runtime(self) -> Runtime:
        if self._runtime is None:
            raise Unavailable("The service is starting")
        return self._runtime

    @runtime.setter
    def runtime(self, value: Runtime | None) -> None:
        self._runtime = value

    ResolvePrincipal = principals.resolve_principal
    CheckEligibility = principals.check_eligibility
    CheckEligibilityBatch = principals.check_eligibility_batch
    GetProfilesForService = principals.get_profiles_for_service
    GetDeliveryContacts = principals.get_delivery_contacts
    GetContactReference = contact_references.get_contact_reference
    GetMyContactReferences = contact_references.get_my_contact_references

    StartContactVerification = contacts.start_contact_verification
    ConfirmContactVerification = contacts.confirm_contact_verification

    RegisterAccount = registration.register_account
    GetMyAccount = profiles.get_my_account
    UpdateMyProfile = profiles.update_my_profile
    RevokeMySessions = profiles.revoke_my_sessions
    BatchGetProfiles = profiles.batch_get_profiles

    CreateOrganization = organizations.create_organization
    ListOrganizations = organizations.list_organizations
    GetOrganization = organizations.get_organization
    UpdateOrganization = organizations.update_organization
    ListOrganizationMembers = organizations.list_organization_members
    SetOrganizationMemberRole = organizations.set_organization_member_role
    RemoveOrganizationMember = organizations.remove_organization_member
    LeaveOrganization = organizations.leave_organization

    CreateOrganizationInvitation = invitations.create_organization_invitation
    ListOrganizationInvitations = invitations.list_organization_invitations
    RevokeOrganizationInvitation = invitations.revoke_organization_invitation
    ListMyOrganizationInvitations = invitations.list_my_organization_invitations
    AcceptOrganizationInvitation = invitations.accept_organization_invitation
    DeclineOrganizationInvitation = invitations.decline_organization_invitation

    AdminListAccounts = profiles.admin_list_accounts
    AdminGetAccount = profiles.admin_get_account
    SuspendAccount = profiles.suspend_account
    ReinstateAccount = profiles.reinstate_account
