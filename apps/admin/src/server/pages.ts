import "server-only";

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
