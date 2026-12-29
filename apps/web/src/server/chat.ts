import "server-only";
import { type ApiClient, unwrap } from "@/lib/api/client";
import { type ChatPage, toMessage } from "@/lib/chat";
import { loadNames } from "./names";

/** The newest messages, those before a place, or everything after a change. With the names of the authors. */
export async function loadChat(api: ApiClient, groupId: string, query: { afterChange?: string; beforeSequence?: string } = {}): Promise<ChatPage> {
  const { messages, latestChange, more } = await unwrap(api.GET("/v1/groups/{groupId}/messages", { params: { path: { groupId }, query: { pageSize: 50, ...query } } }));
  const names = await loadNames(api, messages.map(({ accountId }) => accountId));
  return { messages: messages.map((message) => toMessage(message, names?.get(message.accountId))), latestChange: Number(latestChange), more };
}
