import "server-only";
import { notFound, redirect } from "next/navigation";
import { type ApiClient, type Schemas, unwrap } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { signInPath } from "@/lib/return-to";
import { gatewayApi } from "./gateway";
import { currentSession } from "./session";

/** Who is signed in and what they administer, as Identity says right now. It decides what is shown; the services decide what is allowed. */
export interface Admin {
  accountId: string;
  name: string;
  isPlatform: boolean;
  /** The organizations they are an administrator of. */
  organizations: { organizationId: string; region: string }[];
}

export function adminOf(account: Schemas["Account"] | undefined): Admin | undefined {
  if (!account) return undefined;
  const isPlatform = account.platformRole === "PLATFORM_ROLE_ADMIN";
  const organizations = account.organizations.filter((o) => o.role === "ORGANIZATION_ROLE_ADMIN").map(({ organizationId, region }) => ({ organizationId, region }));
  return isPlatform || organizations.length > 0 ? { accountId: account.accountId, name: account.displayName, isPlatform, organizations } : undefined;
}

/** Load a page's data as an administrator, or send the person to the page that explains what is missing. The role is read again for every page. */
export async function asAdmin<T>(path: string, load: (api: ApiClient, admin: Admin) => Promise<T>): Promise<T> {
  const session = await currentSession();
  if (!session) redirect(signInPath(path));
  const api = gatewayApi(session.id);
  try {
    const admin = adminOf((await unwrap(api.GET("/v1/me"))).account);
    if (!admin) redirect("/no-access");
    return await load(api, admin);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect(signInPath(path, "expired"));
    if (error.reason === "ACCOUNT_NOT_REGISTERED" || error.reason === "ACCOUNT_NOT_ACTIVE") redirect("/no-access");
    if (error.status === 404) notFound();
    throw error;
  }
}

/** Undefined when the services refuse this administrator. The page then says "You may not do this". Every other failure stays one. */
export async function unlessRefused<T>(load: Promise<T>): Promise<T | undefined> {
  try {
    return await load;
  } catch (error) {
    if (error instanceof ApiError && error.reason === "PERMISSION_DENIED") return undefined;
    throw error;
  }
}

export type AccountState = "signed-out" | "unregistered" | "inactive" | "no-role" | "admin";

/** For the page that explains why somebody cannot come in. Unlike asAdmin, it never redirects. */
export async function accountState(): Promise<AccountState> {
  const session = await currentSession();
  if (!session) return "signed-out";
  try {
    return adminOf((await unwrap(gatewayApi(session.id).GET("/v1/me"))).account) ? "admin" : "no-role";
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 401) return "signed-out";
      if (error.reason === "ACCOUNT_NOT_REGISTERED") return "unregistered";
      if (error.reason === "ACCOUNT_NOT_ACTIVE") return "inactive";
    }
    throw error;
  }
}
