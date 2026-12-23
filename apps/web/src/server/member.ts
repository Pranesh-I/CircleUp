import "server-only";
import { notFound, redirect } from "next/navigation";
import { type ApiClient, unwrap } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { signInPath } from "@/lib/return-to";
import { gatewayApi } from "./gateway";
import { currentSession } from "./session";

/** Load a member page's data, or send the person to the page that solves what is missing. */
export async function asMember<T>(path: string, load: (api: ApiClient) => Promise<T>): Promise<T> {
  const session = await currentSession();
  if (!session) redirect(signInPath(path));
  try {
    return await load(gatewayApi(session.id));
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect(signInPath(path, "expired"));
    if (error.reason === "ACCOUNT_NOT_REGISTERED") redirect("/onboarding");
    if (error.reason === "ACCOUNT_NOT_ACTIVE") redirect("/account-unavailable");
    // Group answers strangers with 403, for unknown groups too. Both look like a missing page.
    if (error.status === 404 || error.reason === "NOT_A_MEMBER") notFound();
    throw error;
  }
}

export type AccountState = "signed-out" | "unregistered" | "inactive" | "active";

/** For pages that people open from a link, whatever their state. Unlike asMember, it never redirects. */
export async function accountState(): Promise<AccountState> {
  const session = await currentSession();
  if (!session) return "signed-out";
  try {
    await unwrap(gatewayApi(session.id).GET("/v1/me"));
    return "active";
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 401) return "signed-out";
      if (error.reason === "ACCOUNT_NOT_REGISTERED") return "unregistered";
      if (error.reason === "ACCOUNT_NOT_ACTIVE") return "inactive";
    }
    throw error;
  }
}
