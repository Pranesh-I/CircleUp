import { allPages } from "@/expenses/pages";
import { type ApiClient, type Schemas, unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";

export interface Organization { organizationId: string; name: string; isAdmin: boolean }

/** One's organizations, and the invitations of others that wait for an answer. */
export async function loadOrganizations(api: ApiClient): Promise<{ mine: Organization[]; invitations: Schemas["OrganizationInvitation"][] }> {
  const [{ account }, named, invitations] = await Promise.all([
    unwrap(api.GET("/v1/me")),
    // Names only. A platform administrator gets every organization, so what counts is the account.
    allPages(async (pageToken) => {
      const { organizations, nextPageToken } = await unwrap(api.GET("/v1/organizations", { params: { query: { pageSize: 100, pageToken } } }));
      return { items: organizations, next: nextPageToken };
    }).catch(() => []),
    allPages(async (pageToken) => {
      const list = await unwrap(api.GET("/v1/organization-invitations", { params: { query: { pageSize: 50, pageToken } } }));
      return { items: list.invitations, next: list.nextPageToken };
    }),
  ]);
  if (!account) throw new Error("the API returned no account");
  const names = new Map(named.map((one) => [one.organizationId, one.name]));
  return {
    mine: account.organizations.map(({ organizationId, role }) => ({ organizationId, name: names.get(organizationId) ?? "Unknown organization", isAdmin: role === "ORGANIZATION_ROLE_ADMIN" })),
    invitations,
  };
}

export const answerInvitation = (api: ApiClient, invitationId: string, answer: "accept" | "decline", key: string) => unwrap<unknown>(answer === "accept"
  ? api.POST("/v1/organization-invitations/accept", { params: { header: withKey(key) }, body: { invitationId } })
  : api.POST("/v1/organization-invitations/decline", { params: { header: withKey(key) }, body: { invitationId } }));

export async function leaveOrganization(api: ApiClient, organizationId: string, key: string): Promise<void> {
  try {
    await unwrap(api.POST("/v1/organizations/{organizationId}/leave", { params: { path: { organizationId }, header: withKey(key) } }));
  } catch (error) {
    // Left already, for example after a lost answer.
    if (!(error instanceof ApiError && (error.reason === "NOT_FOUND" || error.reason === "NOT_A_MEMBER"))) throw error;
  }
}

export const LEAVING = { LAST_ORGANIZATION_ADMIN: "You are the only administrator. Make another member an administrator first, in the admin portal." };
export const JOINING = { AGE_NOT_ELIGIBLE: "You do not meet the age requirement of this organization." };
