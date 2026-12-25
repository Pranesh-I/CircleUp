import { expect, it } from "vitest";
import type { Schemas } from "@/lib/api/client";
import { adminOf } from "@/server/admin";

const account = (platformRole: Schemas["PlatformRole"], ...roles: Schemas["OrganizationRole"][]): Schemas["Account"] => ({
  accountId: "a1", displayName: "Asha", avatarUrl: "", status: "ACCOUNT_STATUS_ACTIVE", platformRole, ageAssurance: "AGE_ASSURANCE_SELF_DECLARED", contacts: [],
  organizations: roles.map((role, i) => ({ organizationId: `o${i}`, role, region: "IN" })),
});

it("only a platform administrator or an administrator of an organization is one", () => {
  expect(adminOf(undefined)).toBeUndefined();
  expect(adminOf(account("PLATFORM_ROLE_NONE"))).toBeUndefined();
  expect(adminOf(account("PLATFORM_ROLE_UNSPECIFIED", "ORGANIZATION_ROLE_MEMBER", "ORGANIZATION_ROLE_UNSPECIFIED"))).toBeUndefined();
  expect(adminOf(account("PLATFORM_ROLE_ADMIN"))).toMatchObject({ isPlatform: true, organizations: [] });
});

it("an administrator of one organization is only a member of the other", () => {
  expect(adminOf(account("PLATFORM_ROLE_NONE", "ORGANIZATION_ROLE_MEMBER", "ORGANIZATION_ROLE_ADMIN"))).toEqual({ accountId: "a1", name: "Asha", isPlatform: false, organizations: [{ organizationId: "o1", region: "IN" }] });
});
