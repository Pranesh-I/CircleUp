import type { ApiClient, Schemas } from "./api/client";
import { unwrap } from "./api/client";

const BATCH = 50;
export const UNKNOWN = "Unknown member";

export async function allMembers(api: ApiClient, groupId: string): Promise<Schemas["Member"][]> {
  const all: Schemas["Member"][] = [];
  let pageToken: string | undefined;
  do {
    const page = await unwrap(api.GET("/v1/groups/{groupId}/members", { params: { path: { groupId }, query: { pageSize: 100, pageToken } } }));
    all.push(...page.members);
    pageToken = page.nextPageToken || undefined;
  } while (pageToken);
  return all;
}

/** Names by account ID. The API leaves people out without a reason, so a missing name is normal and not a failure. */
export async function loadNames(api: ApiClient, accountIds: string[]): Promise<Record<string, string>> {
  const unique = [...new Set(accountIds)].filter(Boolean);
  const batches = Array.from({ length: Math.ceil(unique.length / BATCH) }, (_, i) => unique.slice(i * BATCH, (i + 1) * BATCH));
  try {
    const found = await Promise.all(batches.map((ids) => unwrap(api.GET("/v1/profiles", { params: { query: { accountIds: ids } } }))));
    return Object.fromEntries(found.flatMap(({ profiles }) => profiles.map((p) => [p.accountId, p.displayName])));
  } catch {
    return {}; // The rest of the screen is still worth showing.
  }
}
