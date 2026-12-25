import "server-only";
import { type ApiClient, unwrap } from "@/lib/api/client";
import type { Admin } from "./admin";

/** For the actions that nobody took: the first rules came with the installation. */
const NOBODY = "CircleUp itself";

/**
 * Names by account ID, as far as this administrator may see them. The API has no list of names for administrators, so each is
 * asked for on its own. Without a name, a part of the ID tells people apart.
 */
export async function loadNames(api: ApiClient, admin: Admin, accountIds: readonly string[]): Promise<(accountId: string) => string> {
  const names = new Map([[admin.accountId, `${admin.name} (you)`], ["", NOBODY]]);
  await Promise.all([...new Set(accountIds)].filter((id) => !names.has(id)).map(async (accountId) => {
    try {
      const { account } = await unwrap(api.GET("/v1/admin/accounts/{accountId}", { params: { path: { accountId } } }));
      if (account?.displayName) names.set(accountId, account.displayName);
    } catch {
      // Outside this administrator's scope, deleted, or no answer. The rest of the page is still worth showing.
    }
  }));
  return (accountId) => names.get(accountId) ?? `Account ${accountId.slice(0, 8)}`;
}
