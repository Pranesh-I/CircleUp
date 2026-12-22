import "server-only";
import { notFound, redirect } from "next/navigation";
import type { ApiClient } from "@/lib/api/client";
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
    if (error.status === 404) notFound();
    throw error;
  }
}
