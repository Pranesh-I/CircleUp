const PAGES: Record<string, "chat" | "expenses"> = { CHAT_MESSAGE: "chat", SETTLEMENT_CHANGED: "expenses" };

/** The page that a pressed notification is about. Its data comes from outside, so nothing in it is trusted. */
export function pageOf(data: unknown): { groupId: string; page: "chat" | "expenses" } | undefined {
  if (typeof data !== "object" || data === null) return undefined;
  const { kind, group_id: groupId } = data as Record<string, unknown>;
  const page = typeof kind === "string" && Object.hasOwn(PAGES, kind) ? PAGES[kind] : undefined;
  return page && typeof groupId === "string" && /^[0-9a-f-]{36}$/i.test(groupId) ? { groupId, page } : undefined;
}

/** The group whose chat a notification is about. */
export function chatOf(data: unknown): string | undefined {
  const found = pageOf(data);
  return found?.page === "chat" ? found.groupId : undefined;
}
