import "server-only";
import type { ApiClient } from "@/lib/api/client";
import { allMembers } from "@/server/pages";
import { loadNames } from "@/server/names";
import type { Person } from "./expense-form";

/** The current members with names that can be told apart. Only they can take part in a new or changed expense. */
export async function loadPeople(api: ApiClient, groupId: string, me: { accountId: string; displayName: string }): Promise<Person[]> {
  const members = await allMembers(api, groupId);
  const names = await loadNames(api, members.map((m) => m.accountId));
  return members.map(({ accountId }) => ({
    accountId, name: accountId === me.accountId ? `${me.displayName} (you)` : names?.get(accountId) || `Unknown member ${accountId.slice(0, 4)}`,
  }));
}
