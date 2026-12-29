import { useSyncExternalStore } from "react";
import { type ApiClient, unwrap } from "@/lib/api/client";

/** How many chat messages somebody has not seen, by group. In memory only, and the same for every screen. */
let counts: ReadonlyMap<string, number> = new Map();
const listeners = new Set<() => void>();
const change = (next: ReadonlyMap<string, number>) => {
  counts = next;
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const unreadIn = (groupId: string) => counts.get(groupId) ?? 0;
export const useUnread = () => useSyncExternalStore(subscribe, () => counts);
export const forgetUnread = () => change(new Map());
/** Somebody has just read to the end of this conversation. */
export function markSeen(groupId: string): void {
  if (counts.has(groupId)) change(new Map([...counts].filter(([id]) => id !== groupId)));
}

/** Never fails: every page is worth showing without the numbers, and with the last ones that are known. */
export async function loadUnread(api: ApiClient): Promise<void> {
  try {
    const { chats } = await unwrap(api.GET("/v1/me/unread-chats"));
    change(new Map(chats.map(({ groupId, count }) => [groupId, count])));
  } catch {
    // The next look tries again.
  }
}

/** The server stops counting at 100. */
export const shortCount = (count: number) => (count > 99 ? "99+" : String(count));
export const countNew = (count: number) => (count > 99 ? "more than 99 new messages" : count === 1 ? "1 new message" : `${count} new messages`);
/** For a screen reader, behind the name of something. */
export const spokenNew = (count: number) => (count ? `, ${countNew(count)}` : "");
