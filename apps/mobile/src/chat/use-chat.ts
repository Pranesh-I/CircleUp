import { randomUUID } from "expo-crypto";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { api } from "@/auth";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { storageOrigin } from "@/photos/config";
import { files } from "@/photos/files";
import type { Limits } from "@/photos/rules";
import { loadChat, type Message, merge, namesIn, type Outgoing, type ReactionKind, stillOutgoing, toMessage, withoutPerson, withReaction } from "./chat";
import { ChatPhotos } from "./send-photo";

const EVERY_MS = 2_000;
const SLOWEST_MS = 15_000;
/** Asking again would not help until something else changes. */
const FINAL = new Set(["SESSION_EXPIRED", "UNAUTHENTICATED", "NOT_A_MEMBER", "GROUP_NOT_ACTIVE", "ACCOUNT_NOT_ACTIVE", "PERMISSION_DENIED", "NOT_FOUND"]);

interface Chat { messages: Message[]; hasOlder: boolean; outgoing: Outgoing[]; isLoaded: boolean }

/** The message was sent, not its photo, and the server did not find what it answers. */
export const isAnswerGone = ({ answers, photo, error }: Pick<Outgoing, "answers" | "photo" | "error">) => answers !== undefined && (!photo || photo.id !== undefined) && error instanceof ApiError && error.reason === "NOT_FOUND";

/** The conversation of one group, kept up to date while it is on the screen. A new `status` of the group starts again after a final failure. */
export function useChat(groupId: string, me: string | undefined, status: string | undefined, /** Undefined: no photos here. */ limits: Limits | undefined) {
  const [chat, setChat] = useState<Chat>({ messages: [], hasOlder: false, outgoing: [], isLoaded: false });
  const [failures, setFailures] = useState(0);
  const [ended, setEnded] = useState<unknown>();
  const [isLoadingOlder, setLoadingOlder] = useState(false);
  const [sent, setSent] = useState(0);
  const change = useRef<number>(undefined);
  const failed = useRef(0);
  const isSending = useRef(false);
  /** Of the photo that is on its way, 0 to 1. */
  const [progress, setProgress] = useState(0);
  /** Reactions that the server does not know yet, by message. They are shown at once. */
  const [wishes, setWishes] = useState<Record<string, { kind?: ReactionKind }>>({});
  const [refusal, setRefusal] = useState<unknown>();
  const lastWish = useRef(Promise.resolve());
  const photos = useRef<ChatPhotos>(undefined);
  useEffect(() => () => { photos.current?.close(); photos.current = undefined; }, []);

  /** Whether it makes sense to ask again. */
  const look = useRef<() => Promise<boolean>>(undefined);
  look.current = async () => {
    try {
      if (change.current === undefined) {
        const page = await loadChat(api, groupId);
        change.current = page.latestChange;
        setChat((before) => ({ ...before, messages: merge(before.messages, page.messages, false), hasOlder: page.more, isLoaded: true }));
      } else {
        for (let more = true; more;) {
          const page = await loadChat(api, groupId, { afterChange: String(change.current) });
          change.current = Math.max(change.current, page.latestChange);
          more = page.more;
          if (page.messages.length) setChat((before) => ({ ...before, messages: merge(before.messages, page.messages, before.hasOlder), outgoing: stillOutgoing(before.outgoing, before.messages, page.messages, me ?? "") }));
        }
      }
      failed.current = 0;
      setFailures(0);
      setEnded(undefined);
    } catch (error) {
      if (error instanceof ApiError && FINAL.has(error.reason)) {
        setEnded(error);
        return false;
      }
      setFailures(failed.current += 1);
    }
    return true;
  };

  useFocusEffect(useCallback(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let isOver = false;
    let isLooking = false;
    const next = async () => {
      clearTimeout(timer);
      if (isOver || isLooking || AppState.currentState !== "active") return;
      isLooking = true;
      const goesOn = await look.current!();
      isLooking = false;
      if (goesOn && !isOver) timer = setTimeout(() => void next(), Math.min(EVERY_MS * 2 ** Math.min(failed.current, 5), SLOWEST_MS));
    };
    void next();
    const back = AppState.addEventListener("change", () => void next());
    return () => {
      isOver = true;
      clearTimeout(timer);
      back.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId, status]));

  async function loadOlder(): Promise<void> {
    const first = chat.messages[0];
    if (!first || !chat.hasOlder || isLoadingOlder) return;
    setLoadingOlder(true);
    try {
      const page = await loadChat(api, groupId, { beforeSequence: String(first.sequence) });
      // All of them belong before the first one, so none is left out.
      setChat((before) => ({ ...before, messages: merge(before.messages, page.messages, false), hasOlder: page.more }));
    } catch {
      setFailures(failed.current += 1);
    } finally {
      setLoadingOlder(false);
    }
  }

  /** One after the other, so that they arrive in the order in which they were written. */
  const deliver = useRef<(one: Outgoing) => Promise<void>>(undefined);
  deliver.current = async ({ key, text, answers, photo }) => {
    if (isSending.current) return;
    isSending.current = true;
    try {
      let photoId = photo?.id;
      if (photo && !photoId) {
        setProgress(0);
        photos.current ??= new ChatPhotos({ api, files, groupId, origin: storageOrigin, limits: limits! });
        const id = photoId = await photos.current.send(photo.uri, setProgress);
        // Another attempt does not put it into the album again.
        setChat((before) => ({ ...before, outgoing: before.outgoing.map((one) => (one.key === key ? { ...one, photo: { ...photo, id } } : one)) }));
      }
      const { message } = await unwrap(api.POST("/v1/groups/{groupId}/messages", { params: { path: { groupId }, header: withKey(key) }, body: { text, replyTo: answers?.id ?? "", photoId: photoId ?? "" } }));
      setChat((before) => ({
        ...before, outgoing: before.outgoing.filter((one) => one.key !== key),
        messages: message ? merge(before.messages, [toMessage(message, namesIn(before.messages))], false) : before.messages,
      }));
    } catch (error) {
      setChat((before) => ({ ...before, outgoing: before.outgoing.map((one) => (one.key === key ? { ...one, error } : one)) }));
    } finally {
      isSending.current = false;
      setSent((n) => n + 1);
    }
  };
  const next = chat.outgoing.find(({ error }) => !error);
  useEffect(() => { if (next) void deliver.current!(next); }, [next, sent]);

  /** The answer of the server to a change of a message. */
  const learn = (message: Schemas["ChatMessage"] | undefined) => { if (message) setChat((before) => ({ ...before, messages: merge(before.messages, [toMessage(message, namesIn(before.messages))], false) })); };

  /** Without a kind, this person's reaction is taken back. One request after the other, so that the last wish counts. */
  function react(messageId: string, kind: ReactionKind | undefined): void {
    const wish = { kind };
    setWishes((before) => ({ ...before, [messageId]: wish }));
    setRefusal(undefined);
    lastWish.current = lastWish.current.then(async () => {
      try {
        const { message } = await unwrap(api.PUT("/v1/groups/{groupId}/messages/{messageId}/reaction", { params: { path: { groupId, messageId }, header: withKey(randomUUID()) }, body: { kind: kind ?? "CHAT_REACTION_KIND_UNSPECIFIED" } }));
        learn(message);
      } catch (error) {
        setRefusal(error);
      }
      setWishes((before) => (before[messageId] === wish ? Object.fromEntries(Object.entries(before).filter(([id]) => id !== messageId)) : before));
    });
  }

  async function edit(messageId: string, text: string): Promise<void> {
    const { message } = await unwrap(api.PATCH("/v1/groups/{groupId}/messages/{messageId}", { params: { path: { groupId, messageId }, header: withKey(randomUUID()) }, body: { text } }));
    learn(message);
  }

  return {
    ...chat, isLoadingOlder, loadOlder, ended, isUnreachable: failures > 1, react, edit, /** Of a reaction. */ refusal, progress,
    messages: chat.messages.map((one) => { const wish = wishes[one.id]; return wish && me && !one.isDeleted ? { ...one, reactions: withReaction(one.reactions, { accountId: me, name: "You" }, wish.kind) } : one; }),
    /** One message for each photo. The words and the answer belong to the first one. */
    send: (text: string, answers?: Message, uris: string[] = []) => setChat((before) => ({
      ...before, outgoing: [...before.outgoing, { key: randomUUID(), text, answers, photo: uris[0] ? { uri: uris[0] } : undefined }, ...uris.slice(1).map((uri) => ({ key: randomUUID(), text: "", photo: { uri } }))],
    })),
    /** At the end, because everything that was written meanwhile has gone on. If the message that it answers is gone, it goes without it. */
    sendAgain: (key: string) => setChat((before) => ({
      ...before, outgoing: [...before.outgoing.filter((one) => one.key !== key), ...before.outgoing.filter((one) => one.key === key).map(({ text, answers, photo, error }) => ({ key, text, photo, answers: isAnswerGone({ answers, photo, error }) ? undefined : answers }))],
    })),
    discard: (key: string) => setChat((before) => ({ ...before, outgoing: before.outgoing.filter((one) => one.key !== key) })),
    /** The next look brings the final state from the server. */
    forget: (id: string) => setChat((before) => ({ ...before, messages: before.messages.map((one) => (one.id === id ? { ...one, text: "", photoId: "", quote: undefined, reactions: [], isDeleted: true } : one)) })),
    /** Somebody was blocked just now. What they wrote earlier does not change on the server. */
    hide: (accountId: string) => setChat((before) => ({ ...before, messages: withoutPerson(before.messages, accountId) })),
  };
}
