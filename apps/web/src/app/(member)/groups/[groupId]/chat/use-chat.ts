"use client";

import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useCsrfToken } from "@/components/session";
import { browserApi } from "@/components/use-action";
import { usePhotoUpload } from "@/components/use-photo-upload";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { CSRF_HEADER } from "@/lib/api/csrf";
import { ApiError, toApiError } from "@/lib/api/errors";
import { type ChatPage, type Message, merge, namesIn, type Outgoing, type ReactionKind, stillOutgoing, toMessage, withoutPerson, withReaction } from "@/lib/chat";
import { UploadCancelled } from "@/lib/photo-upload";

const EVERY_MS = 2_000;
const SLOWEST_MS = 15_000;
/** Trying again would not help, and the page itself is out of date. */
const FINAL = new Set(["SESSION_EXPIRED", "UNAUTHENTICATED", "CSRF_REJECTED", "NOT_A_MEMBER", "GROUP_NOT_ACTIVE", "ACCOUNT_NOT_ACTIVE", "PERMISSION_DENIED", "NOT_FOUND"]);

export interface ChosenPhoto { file: File; /** A small copy for this page only. */ preview?: string }
type Waiting = Outgoing & { photo?: ChosenPhoto & { id?: string } };
interface Chat { messages: Message[]; hasOlder: boolean; outgoing: Waiting[] }

/** The message was sent, not its photo, and the server did not find what it answers. */
export const isAnswerGone = ({ answers, photo, error }: Pick<Outgoing, "answers" | "photo" | "error">) => answers !== undefined && (!photo || photo.id !== undefined) && error instanceof ApiError && error.reason === "NOT_FOUND";

/** The conversation, kept up to date while this tab is in view. */
export function useChat(groupId: string, me: string, start: ChatPage) {
  const csrfToken = useCsrfToken();
  const router = useRouter();
  const [chat, setChat] = useState<Chat>({ messages: start.messages, hasOlder: start.more, outgoing: [] });
  const [failures, setFailures] = useState(0);
  const [ended, setEnded] = useState<unknown>();
  const [isLoadingOlder, setLoadingOlder] = useState(false);
  const change = useRef(start.latestChange);
  const isSending = useRef(false);
  const [sent, setSent] = useState(0);
  const upload = usePhotoUpload(groupId);
  /** Reactions that the server does not know yet, by message. They are shown at once. */
  const [wishes, setWishes] = useState<Record<string, { kind?: ReactionKind }>>({});
  const [refusal, setRefusal] = useState<unknown>();
  const lastWish = useRef(Promise.resolve());

  async function ask(query: string): Promise<ChatPage> {
    const response = await fetch(`/api/chat/${encodeURIComponent(groupId)}?${query}`, { headers: { [CSRF_HEADER]: csrfToken }, cache: "no-store" });
    if (!response.ok) throw toApiError(response.status, await response.json().catch(() => undefined));
    return (await response.json()) as ChatPage;
  }

  const look = useEffectEvent(async (): Promise<boolean> => {
    try {
      for (let more = true; more;) {
        const page = await ask(`after=${change.current}`);
        change.current = page.latestChange;
        more = page.more;
        if (page.messages.length) setChat((before) => ({ ...before, messages: merge(before.messages, page.messages, before.hasOlder), outgoing: stillOutgoing(before.outgoing, before.messages, page.messages, me) }));
      }
      setFailures(0);
    } catch (error) {
      if (error instanceof ApiError && FINAL.has(error.reason)) {
        setEnded(error);
        if (error.status !== 401) router.refresh();
        return false;
      }
      setFailures((n) => n + 1);
    }
    return true;
  });

  const wait = Math.min(EVERY_MS * 2 ** Math.min(failures, 5), SLOWEST_MS);
  useEffect(() => {
    if (ended) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let isOver = false;
    let isLooking = false;
    const next = async () => {
      clearTimeout(timer);
      if (isLooking || document.visibilityState !== "visible") return;
      isLooking = true;
      const goesOn = await look();
      isLooking = false;
      if (goesOn && !isOver) timer = setTimeout(() => void next(), wait);
    };
    const onLook = () => void next();
    timer = setTimeout(onLook, wait);
    document.addEventListener("visibilitychange", onLook);
    return () => {
      isOver = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onLook);
    };
  }, [ended, wait]);

  async function loadOlder(): Promise<void> {
    const first = chat.messages[0];
    if (!first || !chat.hasOlder || isLoadingOlder) return;
    setLoadingOlder(true);
    try {
      const page = await ask(`before=${first.sequence}`);
      // All of them belong before the first one, so none is left out.
      setChat((before) => ({ ...before, messages: merge(before.messages, page.messages, false), hasOlder: page.more }));
    } catch {
      setFailures((n) => n + 1);
    } finally {
      setLoadingOlder(false);
    }
  }

  /** One after the other, so that they arrive in the order in which they were written. */
  const deliver = useEffectEvent(async ({ key, text, answers, photo }: Waiting) => {
    if (isSending.current) return;
    isSending.current = true;
    try {
      let photoId = photo?.id;
      if (photo && !photoId) {
        const id = photoId = await upload.send(photo.file);
        // Another attempt does not put it into the album again.
        setChat((before) => ({ ...before, outgoing: before.outgoing.map((one) => (one.key === key ? { ...one, photo: { ...photo, id } } : one)) }));
      }
      const { message } = await unwrap(browserApi(csrfToken).POST("/v1/groups/{groupId}/messages", { params: { path: { groupId }, header: withKey(key) }, body: { text, replyTo: answers?.id ?? "", photoId: photoId ?? "" } }));
      setChat((before) => ({
        ...before, outgoing: before.outgoing.filter((one) => one.key !== key),
        messages: message ? merge(before.messages, [toMessage(message, namesIn(before.messages))], false) : before.messages,
      }));
    } catch (error) {
      if (error instanceof UploadCancelled) setChat((before) => ({ ...before, outgoing: before.outgoing.filter((one) => one.key !== key) }));
      else setChat((before) => ({ ...before, outgoing: before.outgoing.map((one) => (one.key === key ? { ...one, error } : one)) }));
    } finally {
      isSending.current = false;
      setSent((n) => n + 1);
    }
  });
  const next = chat.outgoing.find(({ error }) => !error);
  useEffect(() => { if (next) void deliver(next); }, [next, sent]);

  /** The answer of the server to a change of a message. */
  const learn = (message: Schemas["ChatMessage"] | undefined) => { if (message) setChat((before) => ({ ...before, messages: merge(before.messages, [toMessage(message, namesIn(before.messages))], false) })); };

  /** Without a kind, this person's reaction is taken back. One request after the other, so that the last wish counts. */
  function react(messageId: string, kind: ReactionKind | undefined): void {
    const wish = { kind };
    setWishes((before) => ({ ...before, [messageId]: wish }));
    setRefusal(undefined);
    lastWish.current = lastWish.current.then(async () => {
      try {
        const { message } = await unwrap(browserApi(csrfToken).PUT("/v1/groups/{groupId}/messages/{messageId}/reaction", { params: { path: { groupId, messageId }, header: withKey(crypto.randomUUID()) }, body: { kind: kind ?? "CHAT_REACTION_KIND_UNSPECIFIED" } }));
        learn(message);
      } catch (error) {
        setRefusal(error);
      }
      setWishes((before) => (before[messageId] === wish ? Object.fromEntries(Object.entries(before).filter(([id]) => id !== messageId)) : before));
    });
  }

  async function edit(messageId: string, text: string): Promise<void> {
    const { message } = await unwrap(browserApi(csrfToken).PATCH("/v1/groups/{groupId}/messages/{messageId}", { params: { path: { groupId, messageId }, header: withKey(crypto.randomUUID()) }, body: { text } }));
    learn(message);
  }

  return {
    ...chat, isLoadingOlder, loadOlder, ended, isUnreachable: failures > 1, react, edit, /** Of a reaction. */ refusal, upload,
    messages: chat.messages.map((one) => { const wish = wishes[one.id]; return wish && !one.isDeleted ? { ...one, reactions: withReaction(one.reactions, { accountId: me, name: "You" }, wish.kind) } : one; }),
    /** One message for each photo. The words and the answer belong to the first one. */
    send: (text: string, answers?: Message, photos: ChosenPhoto[] = []) => setChat((before) => ({
      ...before, outgoing: [...before.outgoing, { key: crypto.randomUUID(), text, answers, photo: photos[0] }, ...photos.slice(1).map((photo) => ({ key: crypto.randomUUID(), text: "", photo }))],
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
