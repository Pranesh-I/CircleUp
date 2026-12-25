import "server-only";
import { type ApiClient, unwrap } from "@/lib/api/client";
import type { Admin } from "./admin";

/** For the actions that nobody took: the first rules came with the installation. */
const NOBODY = "CircleUp itself";

/** `knows`: whether this administrator got the name, so may open the account. */
export type Names = ((accountId: string) => string) & { knows: (accountId: string) => boolean };

/**
 * Names by account ID, as far as this administrator may see them. The API has no list of names for administrators, so each is
 * asked for on its own. Without a name, a part of the ID tells people apart.
 */
export async function loadNames(api: ApiClient, admin: Admin, accountIds: readonly string[]): Promise<Names> {
  const names = new Map([[admin.accountId, `${admin.name} (you)`], ["", NOBODY]]);
  await Promise.all([...new Set(accountIds)].filter((id) => !names.has(id)).map(async (accountId) => {
    try {
      const { account } = await unwrap(api.GET("/v1/admin/accounts/{accountId}", { params: { path: { accountId } } }));
      if (account?.displayName) names.set(accountId, account.displayName);
    } catch {
      // Outside this administrator's scope, deleted, or no answer. The rest of the page is still worth showing.
    }
  }));
  return Object.assign((accountId: string) => names.get(accountId) ?? `Account ${accountId.slice(0, 8)}`, { knows: (accountId: string) => names.has(accountId) });
}

/** Names of groups by ID, in the same way. */
export async function loadGroupNames(api: ApiClient, groupIds: readonly string[]): Promise<(groupId: string) => string> {
  const names = new Map<string, string>();
  await Promise.all([...new Set(groupIds)].map(async (groupId) => {
    try {
      const { group } = await unwrap(api.GET("/v1/admin/groups/{groupId}", { params: { path: { groupId } } }));
      if (group) names.set(groupId, group.name);
    } catch {
      // As above: a missing name is normal.
    }
  }));
  return (groupId) => names.get(groupId) ?? `Group ${groupId.slice(0, 8)}`;
}
