import { type ApiClient, type Schemas, unwrap } from "@/lib/api/client";
import { loadNames, UNKNOWN } from "@/lib/people";

export type ReactionKind = Exclude<Schemas["ChatReactionKind"], "CHAT_REACTION_KIND_UNSPECIFIED">;
/** In the order in which they are offered. */
export const REACTIONS: { kind: ReactionKind; emoji: string; name: string }[] = [
  { kind: "CHAT_REACTION_KIND_THUMBS_UP", emoji: "👍", name: "Thumbs up" }, { kind: "CHAT_REACTION_KIND_HEART", emoji: "❤️", name: "Heart" },
  { kind: "CHAT_REACTION_KIND_LAUGH", emoji: "😂", name: "Laugh" }, { kind: "CHAT_REACTION_KIND_SURPRISED", emoji: "😮", name: "Surprised" },
  { kind: "CHAT_REACTION_KIND_SAD", emoji: "😢", name: "Sad" }, { kind: "CHAT_REACTION_KIND_THANKS", emoji: "🙏", name: "Thanks" },
];
/** The message above an answer. Without an account it is no longer there for this person. */
export interface Quote { id: string; accountId: string; name: string; text: string; photoId: string }
export interface Reaction { kind: ReactionKind; people: { accountId: string; name: string }[] }
/** One message as the apps show it. `change` grows with everything that happens in the conversation, also when a message is deleted. */
export interface Message {
  id: string; sequence: number; change: number; accountId: string; name: string; text: string; time?: string; isDeleted: boolean; /** Of somebody whom this person has blocked. */ isHidden: boolean;
  isEdited: boolean; /** In the album of the group, or empty. */ photoId: string; quote?: Quote; reactions: Reaction[];
}
/** Written here and not yet known to the server. The key stays the same when it is sent again, so it appears once. */
export interface Outgoing { key: string; text: string; error?: unknown; /** The message it answers. */ answers?: Message; photo?: { uri: string; /** Once it is in the album. */ id?: string } }
/** `more`: earlier messages exist, or later changes when these were asked for. */
export interface ChatPage { messages: Message[]; latestChange: number; more: boolean }

export const MESSAGE_LENGTH = 2_000;
/** The server decides. This only hides what it would refuse. */
const EDIT_MS = 15 * 60_000;
export const canEdit = ({ time, isDeleted }: Message, now = Date.now()) => !isDeleted && now - Date.parse(time ?? "") < EDIT_MS;

export function toMessage(message: Schemas["ChatMessage"], nameOf: (accountId: string) => string | undefined): Message {
  const name = (accountId: string) => nameOf(accountId) || UNKNOWN;
  const { quote } = message;
  return {
    id: message.messageId, sequence: Number(message.sequence), change: Number(message.change), accountId: message.accountId,
    name: name(message.accountId), text: message.text, time: message.createTime, isDeleted: message.deleted, isHidden: message.hidden,
    isEdited: message.editTime !== undefined, photoId: message.photoId ?? "",
    quote: quote && { id: quote.messageId, accountId: quote.accountId, name: name(quote.accountId), text: quote.text, photoId: quote.photoId },
    // A newer server may know more kinds than this app.
    reactions: (message.reactions ?? []).flatMap(({ kind, accountIds }) => (REACTIONS.some((one) => one.kind === kind)
      ? [{ kind: kind as ReactionKind, people: accountIds.map((accountId) => ({ accountId, name: name(accountId) })) }] : [])),
  };
}

/** Everybody whose name these messages need. */
export const peopleIn = (messages: Schemas["ChatMessage"][]) => [...new Set(messages.flatMap(({ accountId, quote, reactions }) => [accountId, quote?.accountId ?? "", ...(reactions ?? []).flatMap(({ accountIds }) => accountIds)]))].filter(Boolean);
/** The names that a conversation shows already. */
export function namesIn(messages: Message[]): (accountId: string) => string | undefined {
  const names = new Map(messages.flatMap(({ accountId, name, quote, reactions }) => [...(quote ? [quote] : []), ...reactions.flatMap(({ people }) => people), { accountId, name }].map((one) => [one.accountId, one.name] as const)));
  return (accountId) => names.get(accountId);
}

/** What stands above an answer now: the answer itself does not change when the message above it does. */
export function quoteOf({ quote }: Message, messages: Message[]): Quote | undefined {
  const original = quote && messages.find(({ id }) => id === quote.id);
  if (!original) return quote;
  const isGone = original.isDeleted || original.isHidden;
  return { id: original.id, accountId: isGone ? "" : original.accountId, name: original.name, text: isGone ? "" : original.text, photoId: isGone ? "" : original.photoId };
}

/** With this person's reaction, or without one. */
export function withReaction(reactions: Reaction[], person: { accountId: string; name: string }, kind: ReactionKind | undefined): Reaction[] {
  const others = reactions.map((one) => ({ ...one, people: one.people.filter(({ accountId }) => accountId !== person.accountId) }));
  if (kind && !others.some((one) => one.kind === kind)) others.push({ kind, people: [] });
  return others.map((one) => (one.kind === kind ? { ...one, people: [...one.people, person] } : one)).filter(({ people }) => people.length);
}
export const reactionOf = (reactions: Reaction[], accountId: string) => reactions.find(({ people }) => people.some((one) => one.accountId === accountId))?.kind;
export const emojiOf = (kind: ReactionKind) => REACTIONS.find((one) => one.kind === kind)!.emoji;
/** For example "👍 Ravi, You". */
export const whoReacted = (reactions: Reaction[], me: string | undefined) => reactions.map(({ kind, people }) => `${emojiOf(kind)} ${people.map(({ accountId, name }) => (accountId === me ? "You" : name)).join(", ")}`).join("  ");

/** Nothing of somebody who was blocked just now. */
export const withoutPerson = (messages: Message[], blocked: string): Message[] => messages.map((one) => ({
  ...one, ...(one.accountId === blocked && { text: "", photoId: "", isHidden: true }),
  quote: one.quote?.accountId === blocked ? { ...one.quote, accountId: "", text: "", photoId: "" } : one.quote,
  reactions: one.reactions.map((given) => ({ ...given, people: given.people.filter(({ accountId }) => accountId !== blocked) })).filter(({ people }) => people.length),
}));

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
  const arrived = incoming.filter((message) => message.accountId === me && !seen.has(message.id));
  return outgoing.filter(({ text, photo }) => {
    // A photo that is still on its way into the album cannot have arrived.
    const at = arrived.findIndex((message) => message.text === text && message.photoId === (photo ? photo.id : ""));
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

export interface ChatRow { message: Message; /** Set on the first message of a day. */ day?: string; isFirst: boolean; isLast: boolean }
/** The newest first, as the list on the screen wants them. */
export const rowsOf = (messages: Message[], dayOf: (message: Message) => string): ChatRow[] => runsOf(messages, dayOf).flatMap((run) => run.messages.map((message, i) => ({
  message, day: i === 0 && run.isNewDay ? run.day : undefined, isFirst: i === 0, isLast: i === run.messages.length - 1,
}))).reverse();

/** The newest messages, those before a place, or everything after a change. With the names of the authors. */
export async function loadChat(api: ApiClient, groupId: string, query: { afterChange?: string; beforeSequence?: string } = {}): Promise<ChatPage> {
  const { messages, latestChange, more } = await unwrap(api.GET("/v1/groups/{groupId}/messages", { params: { path: { groupId }, query: { pageSize: 50, ...query } } }));
  const names = messages.length ? await loadNames(api, peopleIn(messages)) : {};
  return { messages: messages.map((message) => toMessage(message, (accountId) => names[accountId])), latestChange: Number(latestChange), more };
}
