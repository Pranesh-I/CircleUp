"use client";

import { Fragment, type KeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { BlockPerson } from "@/components/block-person";
import { useIsReady } from "@/components/button";
import { ConfirmAction } from "@/components/confirm-action";
import { ErrorNotice } from "@/components/error-notice";
import { Face } from "@/components/face";
import { Icon } from "@/components/icon";
import { type PopItem, PopMenu } from "@/components/pop-menu";
import { SwipeRow } from "@/components/swipe-row";
import { toast } from "@/components/toasts";
import { Button, Notice } from "@/components/ui";
import { useTimeZone } from "@/components/use-time-zone";
import { unwrap, withKey } from "@/lib/api/client";
import { describeError } from "@/lib/api/errors";
import { type ChatPage, type Message, MESSAGE_LENGTH, runsOf } from "@/lib/chat";
import { ownColour } from "@/lib/colours";
import { formatClock, formatDate } from "@/lib/format";
import { isCalm } from "@/lib/motion";
import { matches, piecesOf } from "@/lib/search";
import { ChatSearch } from "./chat-search";
import { useChat } from "./use-chat";
import { useSeen } from "./use-seen";

/** This close to the end, somebody reads the newest messages and wants to see the next one too. */
const NEAR_PX = 120;

export interface Person { accountId: string; name: string; isOnline: boolean }

export function Conversation({ groupId, groupName, me, people, start, closed }: {
  groupId: string; groupName: string; me: string;
  /** The other members. Empty when they could not be loaded. */
  people: Person[];
  start: ChatPage;
  /** Why nobody can write here now. */
  closed?: string;
}) {
  const chat = useChat(groupId, me, start);
  const { outgoing } = chat;
  const messages = useMemo(() => chat.messages.filter(({ isHidden }) => !isHidden), [chat.messages]);
  const zone = useTimeZone();
  const today = formatDate(new Date().toISOString(), zone);
  const box = useRef<HTMLDivElement>(null);
  /** Where somebody was: at the end, or this far from it. Older messages must not move what is being read. */
  const place = useRef({ isAtEnd: true, fromEnd: 0 });
  const first = messages[0]?.id;
  const newest = messages.at(-1)?.sequence ?? 0;
  const shown = useRef(first);
  /** Somebody reads further up. The number is the newest message that they had seen. */
  const [away, setAway] = useState<number>();
  // Also what is hidden: it does not count as new.
  useSeen(groupId, chat.messages.at(-1)?.sequence ?? 0, away === undefined);
  const [toBlock, setToBlock] = useState({ accountId: "", name: "" });
  const askToBlock = useRef<() => void>(null);
  const [search, setSearch] = useState({ text: "", at: 0 });
  const found = search.text ? messages.filter(({ text, isDeleted }) => !isDeleted && matches(text, search.text)) : [];
  // The newest match first, as in the conversation itself.
  const current = found.at(-1 - search.at)?.id;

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
  useEffect(() => {
    if (current) box.current!.querySelector(`[data-message="${CSS.escape(current)}"]`)?.scrollIntoView({ block: "center", behavior: isCalm() ? "auto" : "smooth" });
  }, [current]);

  const missed = away === undefined ? 0 : messages.filter(({ sequence, accountId }) => sequence > away && accountId !== me).length;
  const base = `/groups/${encodeURIComponent(groupId)}`;
  return (
    <section aria-label={`Chat of ${groupName}`} className="chat">
      <header className="chat-header">
        <People people={people} />
        <ChatSearch
          text={search.text} at={search.at} count={found.length} hasOlder={chat.hasOlder} isLoadingOlder={chat.isLoadingOlder}
          onSearch={(text) => setSearch({ text, at: 0 })} onMove={(at) => setSearch({ ...search, at })} onLoadOlder={() => void chat.loadOlder()}
        />
      </header>
      <div className="chat-body">
        <div
          ref={box} role="log" aria-label="Messages" tabIndex={0} className="chat-messages"
          onScroll={({ currentTarget: list }) => {
            const fromEnd = list.scrollHeight - list.scrollTop;
            place.current = { isAtEnd: fromEnd - list.clientHeight < NEAR_PX, fromEnd };
            setAway(place.current.isAtEnd ? undefined : away ?? newest);
            if (list.scrollTop < NEAR_PX && !place.current.isAtEnd) void chat.loadOlder();
          }}
        >
          {chat.hasOlder && <div className="mb-4 text-center"><Button variant="secondary" disabled={chat.isLoadingOlder} onClick={() => void chat.loadOlder()}>{chat.isLoadingOlder ? "Loading…" : "Show older messages"}</Button></div>}
          {messages.length + outgoing.length === 0 && <div className="chat-empty"><span aria-hidden="true"><Icon name="chat" /></span><p><strong>No messages yet.</strong>{!closed && " Write the first one."}</p></div>}
          {runsOf(messages, ({ time }) => formatDate(time, zone)).map(({ day, isNewDay, messages: run }) => {
            const { accountId, name } = run[0]!;
            const isMine = accountId === me;
            return (
              <Fragment key={run[0]!.id}>
                {isNewDay && <p className="photo-day">{day === today ? "Today" : day}</p>}
                <div className={`chat-run ${isMine ? "is-mine" : `colour-${ownColour(accountId)}`}`}>
                  {!isMine && <Face name={name} />}
                  <div className="min-w-0">
                    <p className={isMine ? "sr-only" : "chat-name"}>{isMine ? "You" : name}</p>
                    <ul>
                      {run.map((message) => (
                        <Bubble
                          key={message.id} groupId={groupId} message={message} isMine={isMine} zone={zone} onDeleted={() => chat.forget(message.id)}
                          onBlock={() => { flushSync(() => setToBlock({ accountId, name })); askToBlock.current?.(); }}
                          wanted={search.text} isCurrent={message.id === current} isNew={message.change > start.latestChange}
                        />
                      ))}
                    </ul>
                  </div>
                </div>
              </Fragment>
            );
          })}
          {outgoing.length > 0 && (
            <ul className="chat-run is-mine is-outgoing">
              {outgoing.map(({ key, text, error }) => (
                <li key={key} className="is-new">
                  <div className="bubble"><span className="bubble-text">{text}</span>{!error && <span className="bubble-line">Sending…</span>}</div>
                  {error ? (
                    <div role="alert" className="chat-failed">
                      <p className="text-sm text-danger">Not sent. {describeError(error)}</p>
                      <div className="mt-1 flex flex-wrap justify-end gap-2">
                        <Button variant="secondary" onClick={() => chat.sendAgain(key)}>Send again</Button>
                        <Button variant="secondary" onClick={() => chat.discard(key)}>Remove</Button>
                      </div>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
        {away !== undefined && (
          <button
            type="button" className="chat-newest" aria-label={missed ? `Go to the newest message, ${missed} new` : "Go to the newest message"}
            onClick={() => { const list = box.current!; list.scrollTo({ top: list.scrollHeight, behavior: isCalm() ? "auto" : "smooth" }); }}
          >
            <Icon name="down" />{missed > 0 && <span aria-hidden="true">{missed}</span>}
          </button>
        )}
      </div>
      <BlockPerson key={toBlock.accountId} name={toBlock.name} target={{ blockedAccountId: toBlock.accountId }} trigger={<></>} ask={askToBlock} onDone={() => { chat.hide(toBlock.accountId); toast(`${toBlock.name} is blocked.`); }} />
      <div className="chat-foot">
        {chat.ended ? <ErrorNotice error={chat.ended} /> : chat.isUnreachable && <Notice>New messages cannot be loaded at the moment. CircleUp keeps trying.</Notice>}
        {closed ? <Notice>{closed}</Notice> : <Composer base={base} groupName={groupName} onSend={(text) => { place.current.isAtEnd = true; chat.send(text); }} />}
      </div>
    </section>
  );
}

/** Who reads along. The faces spread out under the mouse. */
function People({ people }: { people: Person[] }) {
  const online = people.filter(({ isOnline }) => isOnline).length;
  return (
    <div className="chat-people">
      {people.length > 0 && <span aria-hidden="true" className="faces">{people.slice(0, 4).map(({ accountId, name }) => <span key={accountId} className={`colour-${ownColour(accountId)}`}><Face name={name} /></span>)}</span>}
      <div className="min-w-0">
        <p className="truncate font-semibold">{people.length ? people.map(({ name }) => name).join(", ") : "Only the members of this group can read this"}</p>
        {people.length > 0 && (online ? <p className="is-online">{online === 1 ? "1 other person is online" : `${online} others are online`}</p> : <p className="text-sm text-muted">Nobody else is online now</p>)}
      </div>
    </div>
  );
}

function Bubble({ groupId, message: { id, text, time, isDeleted }, isMine, zone, onDeleted, onBlock, wanted, isCurrent, isNew }: {
  groupId: string; message: Message; isMine: boolean; zone?: string; onDeleted: () => void; onBlock: () => void; wanted: string; isCurrent: boolean; isNew: boolean;
}) {
  const ask = useRef<() => void>(null);
  const start = text.slice(0, 60);
  const bubble = (menu?: React.ReactNode) => (
    <div className={`bubble ${isDeleted ? "is-deleted" : ""} ${isCurrent ? "is-current" : ""}`}>
      <span className="bubble-text">{isDeleted ? "This message was deleted" : wanted ? piecesOf(text, wanted).map((piece, i) => (piece.isMatch ? <mark key={i}>{piece.text}</mark> : piece.text)) : text}</span>
      <span className="bubble-line"><time dateTime={time}>{formatClock(time, zone)}</time>{isMine && !isDeleted && <Sent />}</span>
      {menu}
    </div>
  );
  return (
    // What arrives from somebody else pops up. One's own message did that already while it was being sent.
    <li data-message={id} className={isNew ? (isMine ? "is-sent" : "is-new") : undefined}>
      {isDeleted ? bubble() : !isMine ? bubble(<Options label={`Options for the message: ${start}`} text={text} onBlock={onBlock} />) : (
        <ConfirmAction
          label="Delete" title="Delete this message?" confirm="Delete" confirming="Deleting…"
          ask={ask} trigger={<SwipeRow icon="trash" onSwipe={() => ask.current?.()}>{bubble(<Options label={`Options for your message: ${start}`} text={text} onDelete={() => ask.current?.()} />)}</SwipeRow>}
          perform={(api, key) => unwrap(api.DELETE("/v1/groups/{groupId}/messages/{messageId}", { params: { path: { groupId, messageId: id }, header: withKey(key) } }))}
          onDone={onDeleted}
        >
          It disappears for everybody in the group. Somebody may have read it already. This cannot be undone.
        </ConfirmAction>
      )}
    </li>
  );
}

function Options({ label, text, onDelete, onBlock }: { label: string; text: string; onDelete?: () => void; onBlock?: () => void }) {
  const copy: PopItem = { label: "Copy", icon: "copy", onSelect: () => void navigator.clipboard.writeText(text).then(() => toast("The message was copied."), () => undefined) };
  const items: PopItem[] = [copy, ...(onDelete ? [{ label: "Delete", icon: "trash" as const, isDanger: true, onSelect: onDelete }] : []), ...(onBlock ? [{ label: "Block this person", icon: "block" as const, onSelect: onBlock }] : [])];
  return (
    <PopMenu label={label} className="bubble-menu" items={items}>
      <Icon name="down" />
    </PopMenu>
  );
}

/** One tick: the server has it. CircleUp does not know who read it, so there is no second one. */
function Sent() {
  return <><svg viewBox="0 0 24 24" aria-hidden="true" className="sent-mark" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.500l4.500 4.500L19 7.500" pathLength="1" /></svg><span className="sr-only">Sent</span></>;
}

function Composer({ base, groupName, onSend }: { base: string; groupName: string; onSend: (text: string) => void }) {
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
      <PopMenu
        label="Add something else" className="chat-plus"
        items={[{ label: "Photo", icon: "photo", href: `${base}/photos` }, { label: "Expense", icon: "money", href: `${base}/expenses/new` }, { label: "Event", icon: "event", href: `${base}/events/new` }, { label: "Poll", icon: "poll", href: `${base}/events/polls/new` }, { label: "Place on the map", icon: "map", href: `${base}/location` }]}
      >
        <Icon name="plus" />
      </PopMenu>
      <textarea
        ref={field} rows={1} aria-label={`Message ${groupName}`} placeholder={`Message ${groupName}`} maxLength={MESSAGE_LENGTH} disabled={!isReady} autoComplete="off"
        value={text} onChange={(event) => setText(event.target.value)} onKeyDown={onKeyDown}
      />
      <button type="submit" aria-label="Send" className="chat-send" disabled={!isReady || !text.trim()}><Icon name="send" /></button>
    </form>
  );
}
