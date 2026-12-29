/** The group whose chat a pressed notification is about. Its data comes from outside, so nothing in it is trusted. */
export function chatOf(data: unknown): string | undefined {
  if (typeof data !== "object" || data === null) return undefined;
  const { kind, group_id: groupId } = data as Record<string, unknown>;
  return kind === "CHAT_MESSAGE" && typeof groupId === "string" && /^[0-9a-f-]{36}$/i.test(groupId) ? groupId : undefined;
}
