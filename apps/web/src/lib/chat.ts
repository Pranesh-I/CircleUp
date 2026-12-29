import type { Schemas } from "./api/client";

/** One message as the apps show it. `change` grows with everything that happens in the conversation, also when a message is deleted. */
export interface Message { id: string; sequence: number; change: number; accountId: string; name: string; text: string; time?: string; isDeleted: boolean; /** Of somebody whom this person has blocked. */ isHidden: boolean }
/** Written here and not yet known to the server. The key stays the same when it is sent again, so it appears once. */
export interface Outgoing { key: string; text: string; error?: unknown }
/** The answer of /api/chat/{groupId}. */
export interface ChatPage { messages: Message[]; latestChange: number; more: boolean }

export const MESSAGE_LENGTH = 2_000;
/** The server stops counting at 100. */
export const countNew = (count: number) => (count > 99 ? "more than 99 new messages" : count === 1 ? "1 new message" : `${count} new messages`);

export const toMessage = (message: Schemas["ChatMessage"], name: string | undefined): Message => ({
  id: message.messageId, sequence: Number(message.sequence), change: Number(message.change), accountId: message.accountId,
  name: name || "Unknown member", text: message.text, time: message.createTime, isDeleted: message.deleted, isHidden: message.hidden,
});

/**
 * What is known, with what the server said now. The later change of a message counts, whatever came first.
 * `hasOlder` says that earlier messages are not loaded: a change of one of those would otherwise stand there alone.
 */
export function merge(known: Message[], incoming: Message[], hasOlder: boolean): Message[] {
  const first = known[0]?.sequence ?? 0;
  const byId = new Map(known.map((message) => [message.id, message]));
  for (const message of incoming) {
    const before = byId.get(message.id);
    if (before ? before.change < message.change : !hasOlder || message.sequence > first) byId.set(message.id, message);
  }
  return [...byId.values()].sort((a, b) => a.sequence - b.sequence);
}

/** Without those that arrived although their own answer has not, or was lost. */
export function stillOutgoing(outgoing: Outgoing[], known: Message[], incoming: Message[], me: string): Outgoing[] {
  const seen = new Set(known.map(({ id }) => id));
  const arrived = incoming.filter((message) => message.accountId === me && !seen.has(message.id)).map(({ text }) => text);
  return outgoing.filter(({ text }) => {
    const at = arrived.indexOf(text);
    if (at >= 0) arrived.splice(at, 1);
    return at < 0;
  });
}

/** Messages of one person on one day that follow each other. */
export function runsOf(messages: Message[], dayOf: (message: Message) => string): { day: string; isNewDay: boolean; messages: Message[] }[] {
  const runs: { day: string; isNewDay: boolean; messages: Message[] }[] = [];
  for (const message of messages) {
    const last = runs.at(-1);
    const day = dayOf(message);
    if (last?.day === day && last.messages[0]!.accountId === message.accountId) last.messages.push(message);
    else runs.push({ day, isNewDay: last?.day !== day, messages: [message] });
  }
  return runs;
}
