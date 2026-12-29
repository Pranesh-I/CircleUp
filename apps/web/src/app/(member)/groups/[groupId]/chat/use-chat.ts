"use client";

import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useCsrfToken } from "@/components/session";
import { browserApi } from "@/components/use-action";
import { unwrap, withKey } from "@/lib/api/client";
import { CSRF_HEADER } from "@/lib/api/csrf";
import { ApiError, toApiError } from "@/lib/api/errors";
import { type ChatPage, type Message, merge, type Outgoing, stillOutgoing, toMessage } from "@/lib/chat";

const EVERY_MS = 2_000;
const SLOWEST_MS = 15_000;
/** Trying again would not help, and the page itself is out of date. */
const FINAL = new Set(["SESSION_EXPIRED", "UNAUTHENTICATED", "CSRF_REJECTED", "NOT_A_MEMBER", "GROUP_NOT_ACTIVE", "ACCOUNT_NOT_ACTIVE", "PERMISSION_DENIED", "NOT_FOUND"]);

interface Chat { messages: Message[]; hasOlder: boolean; outgoing: Outgoing[] }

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
  const deliver = useEffectEvent(async ({ key, text }: Outgoing) => {
    if (isSending.current) return;
    isSending.current = true;
    try {
      const { message } = await unwrap(browserApi(csrfToken).POST("/v1/groups/{groupId}/messages", { params: { path: { groupId }, header: withKey(key) }, body: { text } }));
      setChat((before) => ({
        ...before, outgoing: before.outgoing.filter((one) => one.key !== key),
        messages: message ? merge(before.messages, [toMessage(message, undefined)], false) : before.messages,
      }));
    } catch (error) {
      setChat((before) => ({ ...before, outgoing: before.outgoing.map((one) => (one.key === key ? { ...one, error } : one)) }));
    } finally {
      isSending.current = false;
      setSent((n) => n + 1);
    }
  });
  const next = chat.outgoing.find(({ error }) => !error);
  useEffect(() => { if (next) void deliver(next); }, [next, sent]);

  return {
    ...chat, isLoadingOlder, loadOlder, ended, isUnreachable: failures > 1,
    send: (text: string) => setChat((before) => ({ ...before, outgoing: [...before.outgoing, { key: crypto.randomUUID(), text }] })),
    /** At the end, because everything that was written meanwhile has gone on. */
    sendAgain: (key: string) => setChat((before) => ({ ...before, outgoing: [...before.outgoing.filter((one) => one.key !== key), ...before.outgoing.filter((one) => one.key === key).map(({ text }) => ({ key, text }))] })),
    discard: (key: string) => setChat((before) => ({ ...before, outgoing: before.outgoing.filter((one) => one.key !== key) })),
    /** The next look brings the final state from the server. */
    forget: (id: string) => setChat((before) => ({ ...before, messages: before.messages.map((one) => (one.id === id ? { ...one, text: "", isDeleted: true } : one)) })),
    /** Somebody was blocked just now. What they wrote earlier does not change on the server. */
    hide: (accountId: string) => setChat((before) => ({ ...before, messages: before.messages.map((one) => (one.accountId === accountId ? { ...one, text: "", isHidden: true } : one)) })),
  };
}
