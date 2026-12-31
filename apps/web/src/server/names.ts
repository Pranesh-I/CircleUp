import "server-only";
import { type ApiClient, unwrap } from "@/lib/api/client";

/** The most that the API answers at once. */
const BATCH = 50;

/** Names by account ID. The API leaves people out without a reason, so a missing name is normal. Undefined: no answer. */
export async function loadNames(api: ApiClient, accountIds: string[]): Promise<Map<string, string> | undefined> {
  const unique = [...new Set(accountIds)];
  if (unique.length === 0) return new Map();
  try {
    const batches = Array.from({ length: Math.ceil(unique.length / BATCH) }, (_, i) => unique.slice(i * BATCH, (i + 1) * BATCH));
    const found = await Promise.all(batches.map((accountIds) => unwrap(api.GET("/v1/profiles", { params: { query: { accountIds } } }))));
    return new Map(found.flatMap(({ profiles }) => profiles.map((p) => [p.accountId, p.displayName] as const)));
  } catch {
    return undefined; // The rest of the page is still worth showing.
  }
}
