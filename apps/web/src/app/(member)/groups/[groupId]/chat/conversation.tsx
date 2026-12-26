"use client";

import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useIsReady } from "@/components/button";
import { ConfirmAction } from "@/components/confirm-action";
import { ErrorNotice } from "@/components/error-notice";
import { Face } from "@/components/face";
import { Icon } from "@/components/icon";
import { Button, Notice } from "@/components/ui";
import { useTimeZone } from "@/components/use-time-zone";
import { unwrap, withKey } from "@/lib/api/client";
import { describeError } from "@/lib/api/errors";
import { type ChatPage, type Message, MESSAGE_LENGTH, runsOf } from "@/lib/chat";
import { formatClock, formatDate } from "@/lib/format";
import { useChat } from "./use-chat";

/** This close to the end, somebody reads the newest messages and wants to see the next one too. */
const NEAR_PX = 120;

export function Conversation({ groupId, groupName, me, start, closed }: {
  groupId: string; groupName: string; me: string; start: ChatPage;
  /** Why nobody can write here now. */
  closed?: string;
}) {
  const chat = useChat(groupId, me, start);
  const { messages, outgoing } = chat;
  const zone = useTimeZone();
  const today = formatDate(new Date().toISOString(), zone);
  const box = useRef<HTMLDivElement>(null);
  /** Where somebody was: at the end, or this far from it. Older messages must not move what is being read. */
  const place = useRef({ isAtEnd: true, fromEnd: 0 });
  const first = messages[0]?.id;
  const shown = useRef(first);

  useLayoutEffect(() => {
    const list = box.current!;
    if (place.current.isAtEnd) list.scrollTop = list.scrollHeight;
    else if (shown.current !== first) list.scrollTop = list.scrollHeight - place.current.fromEnd;
    shown.current = first;
  }, [first, messages, outgoing]);
  // The keyboard of a phone and a longer text make the list smaller.
  useEffect(() => {
    const list = box.current!;
    const watcher = new ResizeObserver(() => { if (place.current.isAtEnd) list.scrollTop = list.scrollHeight; });
    watcher.observe(list);
    return () => watcher.disconnect();
  }, []);

  return (
    <div className="chat">
      <div
        ref={box} role="log" aria-label="Messages" tabIndex={0} className="chat-messages"
        onScroll={({ currentTarget: list }) => {
          const fromEnd = list.scrollHeight - list.scrollTop;
          place.current = { isAtEnd: fromEnd - list.clientHeight < NEAR_PX, fromEnd };
          if (list.scrollTop < NEAR_PX && !place.current.isAtEnd) void chat.loadOlder();
        }}
      >
        {chat.hasOlder && <div className="mb-4 text-center"><Button variant="secondary" disabled={chat.isLoadingOlder} onClick={() => void chat.loadOlder()}>{chat.isLoadingOlder ? "Loading…" : "Show older messages"}</Button></div>}
        {messages.length + outgoing.length === 0 && <p className="py-10 text-center text-muted">No messages yet.{!closed && " Write the first one."}</p>}
        {runsOf(messages, ({ time }) => formatDate(time, zone)).map(({ day, isNewDay, messages: run }) => {
          const { accountId, name } = run[0]!;
          const isMine = accountId === me;
          return (
            <div key={run[0]!.id}>
              {isNewDay && <p className="photo-day">{day === today ? "Today" : day}</p>}
              <div className={`chat-run ${isMine ? "is-mine" : ""}`}>
                {!isMine && <Face name={name} />}
                <div className="min-w-0">
                  <p className={isMine ? "sr-only" : "mb-1 text-sm font-medium break-words"}>{isMine ? "You" : name}</p>
                  <ul>{run.map((message) => <Bubble key={message.id} groupId={groupId} message={message} isMine={isMine} zone={zone} onDeleted={() => chat.forget(message.id)} />)}</ul>
                </div>
              </div>
            </div>
          );
        })}
        {outgoing.length > 0 && (
          <ul className="chat-run is-mine is-outgoing">
            {outgoing.map(({ key, text, error }) => (
              <li key={key}>
                <p className="bubble">{text}</p>
                {error ? (
                  <div role="alert">
                    <p className="text-sm text-danger">Not sent. {describeError(error)}</p>
                    <div className="mt-1 flex flex-wrap justify-end gap-2">
                      <Button variant="secondary" onClick={() => chat.sendAgain(key)}>Send again</Button>
                      <Button variant="secondary" onClick={() => chat.discard(key)}>Remove</Button>
                    </div>
                  </div>
                ) : <p className="text-sm text-muted">Sending…</p>}
              </li>
            ))}
          </ul>
        )}
      </div>
      {chat.ended ? <ErrorNotice error={chat.ended} /> : chat.isUnreachable && <Notice>New messages cannot be loaded at the moment. CircleUp keeps trying.</Notice>}
      {closed ? <Notice>{closed}</Notice> : <Composer groupName={groupName} onSend={(text) => { place.current.isAtEnd = true; chat.send(text); }} />}
    </div>
  );
}

function Bubble({ groupId, message: { id, text, time, isDeleted }, isMine, zone, onDeleted }: { groupId: string; message: Message; isMine: boolean; zone?: string; onDeleted: () => void }) {
  return (
    <li>
      <p className={`bubble ${isDeleted ? "is-deleted" : ""}`}>{isDeleted ? "This message was deleted" : text}</p>
      <div className="chat-line">
        <time dateTime={time}>{formatClock(time, zone)}</time>
        {isMine && !isDeleted && (
          <ConfirmAction
            label="Delete" accessibleLabel={`Delete your message: ${text.slice(0, 60)}`} title="Delete this message?" confirm="Delete" confirming="Deleting…"
            perform={(api, key) => unwrap(api.DELETE("/v1/groups/{groupId}/messages/{messageId}", { params: { path: { groupId, messageId: id }, header: withKey(key) } }))}
            onDone={onDeleted}
          >
            It disappears for everybody in the group. Somebody may have read it already. This cannot be undone.
          </ConfirmAction>
        )}
      </div>
    </li>
  );
}

function Composer({ groupName, onSend }: { groupName: string; onSend: (text: string) => void }) {
  const isReady = useIsReady();
  const [text, setText] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);

  function send() {
    field.current?.focus();
    if (!text.trim()) return;
    onSend(text.trim());
    setText("");
  }

  function onKeyDown(event: KeyboardEvent) {
    // With a keyboard, Enter sends. On a touch screen it is the only way to a new line. While somebody composes a character, it only chooses it.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || matchMedia("(pointer: coarse)").matches) return;
    event.preventDefault();
    send();
  }

  return (
    <form className="chat-composer" onSubmit={(event) => { event.preventDefault(); send(); }}>
      <textarea
        ref={field} rows={1} aria-label={`Message ${groupName}`} placeholder={`Message ${groupName}`} maxLength={MESSAGE_LENGTH} disabled={!isReady} autoComplete="off"
        value={text} onChange={(event) => setText(event.target.value)} onKeyDown={onKeyDown}
      />
      <button type="submit" aria-label="Send" disabled={!isReady || !text.trim()}><Icon name="send" /></button>
    </form>
  );
}
