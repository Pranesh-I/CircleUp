import "server-only";
import { type ApiClient, unwrap } from "@/lib/api/client";

/** Names by account ID. The API leaves people out without a reason, so a missing name is normal. Undefined: no answer. */
export async function loadNames(api: ApiClient, accountIds: string[]): Promise<Map<string, string> | undefined> {
  const unique = [...new Set(accountIds)];
  if (unique.length === 0) return new Map();
  try {
    const { profiles } = await unwrap(api.GET("/v1/profiles", { params: { query: { accountIds: unique } } }));
    return new Map(profiles.map((p) => [p.accountId, p.displayName]));
  } catch {
    return undefined; // The rest of the page is still worth showing.
  }
}
