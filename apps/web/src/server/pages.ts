import "server-only";
import { type ApiClient, type Schemas, unwrap } from "@/lib/api/client";

const MOST_PAGES = 20;

/** Everything from a paged list that is known to be short. */
export async function allPages<T>(load: (pageToken: string | undefined) => Promise<{ items: T[]; next: string }>): Promise<T[]> {
  const found: T[] = [];
  let token: string | undefined;
  for (let i = 0; i < MOST_PAGES; i += 1) {
    const { items, next } = await load(token);
    found.push(...items);
    if (!next) break;
    token = next;
  }
  return found;
}

export function allMembers(api: ApiClient, groupId: string): Promise<Schemas["Member"][]> {
  return allPages(async (pageToken) => {
    const { members, nextPageToken } = await unwrap(api.GET("/v1/groups/{groupId}/members", { params: { path: { groupId }, query: { pageSize: 100, pageToken } } }));
    return { items: members, next: nextPageToken };
  });
}
