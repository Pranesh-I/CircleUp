import { type ApiClient, type Schemas, unwrap } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";

const MOST_PAGES = 20;
type Page<T> = { items: T[]; next: string };

/** The first pages of a list, one after the other, and where it goes on. */
export async function somePages<T>(count: number, load: (pageToken: string | undefined) => Promise<Page<T>>): Promise<Page<T>> {
  const found: T[] = [];
  let next = "";
  for (let i = 0; i < count; i += 1) {
    const page = await load(next || undefined);
    found.push(...page.items);
    next = page.next;
    if (!next) break;
  }
  return { items: found, next };
}

/** Everything from a paged list that is known to be short. */
export const allPages = async <T>(load: (pageToken: string | undefined) => Promise<Page<T>>) => (await somePages(MOST_PAGES, load)).items;

export function allMembers(api: ApiClient, groupId: string): Promise<Schemas["Member"][]> {
  return allPages(async (pageToken) => {
    const { members, nextPageToken } = await unwrap(api.GET("/v1/groups/{groupId}/members", { params: { path: { groupId }, query: { pageSize: 100, pageToken } } }));
    return { items: members, next: nextPageToken };
  });
}

/** States of a group or its rules, not failures. A list explains them. */
export function closedReason(error: unknown): "FEATURE_DISABLED" | "GROUP_NOT_ACTIVE" | undefined {
  return error instanceof ApiError && (error.reason === "FEATURE_DISABLED" || error.reason === "GROUP_NOT_ACTIVE") ? error.reason : undefined;
}

/** The API answered no. What is on the screen is probably out of date. */
export const isRefusal = (error: unknown) => error instanceof ApiError && !error.isAmbiguous && error.status !== 401;
