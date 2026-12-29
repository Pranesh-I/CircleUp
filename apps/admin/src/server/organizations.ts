import "server-only";
import { type ApiClient, type Schemas, unwrap } from "@/lib/api/client";
import type { Admin } from "./admin";
import { allPages } from "./pages";

/** The organizations this person administers: all of them for a platform administrator. By name. */
export async function administeredOrganizations(api: ApiClient, admin: Admin): Promise<Schemas["Organization"][]> {
  const all = await allPages(async (pageToken) => {
    const { organizations, nextPageToken } = await unwrap(api.GET("/v1/organizations", { params: { query: { pageSize: 100, pageToken } } }));
    return { items: organizations, next: nextPageToken };
  });
  const own = new Set(admin.organizations.map((o) => o.organizationId));
  return all.filter((o) => admin.isPlatform || own.has(o.organizationId)).sort((a, b) => a.name.localeCompare(b.name, "en"));
}
