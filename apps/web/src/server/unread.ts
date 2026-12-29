import "server-only";
import { type ApiClient, unwrap } from "@/lib/api/client";

/** New chat messages by group. Every page is worth showing without them. */
export const loadUnread = (api: ApiClient): Promise<Map<string, number>> =>
  unwrap(api.GET("/v1/me/unread-chats")).then(({ chats }) => new Map(chats.map(({ groupId, count }) => [groupId, count])), () => new Map());
