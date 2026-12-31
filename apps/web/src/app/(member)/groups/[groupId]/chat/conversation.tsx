"use client";

import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { BlockPerson } from "@/components/block-person";
import { ConfirmAction } from "@/components/confirm-action";
import { ErrorNotice } from "@/components/error-notice";
import { Face } from "@/components/face";
import { Icon } from "@/components/icon";
import { type PopItem, PopMenu } from "@/components/pop-menu";
import { SwipeRow } from "@/components/swipe-row";
import { toast } from "@/components/toasts";
import { Button, Notice } from "@/components/ui";
import { STAGES, UnreadableFile, UPLOAD_MESSAGES } from "@/components/use-photo-upload";
import { useTimeZone } from "@/components/use-time-zone";
import { unwrap, withKey } from "@/lib/api/client";
import { ApiError, describeError } from "@/lib/api/errors";
import { canEdit, type ChatPage, emojiOf, type Message, type Quote, quoteOf, REACTIONS, type ReactionKind, reactionOf, runsOf, whoReacted } from "@/lib/chat";
import { ownColour } from "@/lib/colours";
import { formatClock, formatDate } from "@/lib/format";
import { isCalm } from "@/lib/motion";
import { matches, piecesOf } from "@/lib/search";
import { ChatPhoto } from "./chat-photo";
import { ChatSearch } from "./chat-search";
import { Composer, type Draft, type PhotoLimits } from "./composer";
import { isAnswerGone, useChat } from "./use-chat";
import { useSeen } from "./use-seen";

/** This close to the end, somebody reads the newest messages and wants to see the next one too. */
const NEAR_PX = 120;

export interface Person { accountId: string; name: string; isOnline: boolean }

export function Conversation({ groupId, groupName, me, people, start, limits, closed }: {
  groupId: string; groupName: string; me: string;
  /** The other members. Empty when they could not be loaded. */
  people: Person[];
  start: ChatPage;
  /** Undefined: no photos here. */
  limits?: PhotoLimits;
  /** Why nobody can write here now. */
  closed?: string;
}) {
  const chat = useChat(groupId, me, start);
  const { outgoing } = chat;
  const [draft, setDraft] = useState<Draft>();
  const messages = useMemo(() => chat.messages.filter(({ isHidden }) => !isHidden), [chat.messages]);
  // Whoever writes about a message that is gone now starts again.
  const target = draft && messages.find(({ id }) => id === draft.message.id);
  const about = target && !target.isDeleted ? draft : undefined;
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

  function show(id: string) {
    const row = box.current!.querySelector(`[data-message="${CSS.escape(id)}"]`);
    row?.scrollIntoView({ block: "center", behavior: isCalm() ? "auto" : "smooth" });
    row?.animate({ backgroundColor: ["rgb(255 215 74 / 55%)", "transparent"] }, 1_800);
  }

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
                          key={message.id} groupId={groupId} message={message} me={me} zone={zone} canWrite={!closed && !chat.ended} onDeleted={() => chat.forget(message.id)}
                          quote={quoteOf(message, chat.messages)} onShowQuoted={messages.some(({ id }) => id === message.quote?.id) ? () => show(message.quote!.id) : undefined}
                          onReact={(kind) => chat.react(message.id, kind)} onDraft={(kind) => flushSync(() => setDraft({ kind, message, name: isMine ? "yourself" : name }))}
                          onBlock={() => { flushSync(() => setToBlock({ accountId, name })); askToBlock.current?.(); }}
                          wanted={search.text} isCurrent={message.id === current} isNew={message.sequence > start.latestChange}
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
              {outgoing.map(({ key, text, answers, photo, error }) => {
                const isUploading = photo && !photo.id && !error && key === outgoing.find((one) => !one.error)?.key && chat.upload.stage;
                return (
                  <li key={key} className="is-new">
                    <div className={`bubble ${photo ? "has-photo" : ""}`}>
                      {answers && <QuoteLine quote={quoteOf({ ...answers, quote: { ...answers } }, chat.messages)!} me={me} />}
                      {/* eslint-disable-next-line @next/next/no-img-element -- a copy that exists only on this page */}
                      {photo && <span className="chat-photo">{photo.preview && <img src={photo.preview} alt={photo.file.name} />}</span>}
                      <span className="bubble-text">{text}</span>
                      {!error && <span className="bubble-line" role="status">{isUploading ? isUploading === "sending" ? `Uploading ${Math.floor(chat.upload.progress * 100)}%` : STAGES[isUploading] : "Sending…"}</span>}
                    </div>
                    {isUploading && isUploading !== "checking" && <Button variant="secondary" onClick={chat.upload.cancel}>Cancel</Button>}
                    {error ? (
                      <div role="alert" className="chat-failed">
                        <p className="text-sm text-danger">Not sent. {explain({ answers, photo, error })}</p>
                        <div className="mt-1 flex flex-wrap justify-end gap-2">
                          <Button variant="secondary" onClick={() => chat.sendAgain(key)}>Send again</Button>
                          <Button variant="secondary" onClick={() => chat.discard(key)}>Remove</Button>
                        </div>
                      </div>
                    ) : null}
                  </li>
                );
              })}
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
        <ErrorNotice error={chat.refusal} messages={{ NOT_FOUND: "This message was deleted." }} />
        {closed ? <Notice>{closed}</Notice> : (
          <Composer
            base={base} groupName={groupName} limits={limits} draft={about} onEnd={() => setDraft(undefined)} onEdit={({ id }, text) => chat.edit(id, text)}
            onSend={(text, photos) => { place.current.isAtEnd = true; chat.send(text, about?.message, photos); setDraft(undefined); }}
          />
        )}
      </div>
    </section>
  );
}

function explain(one: Parameters<typeof isAnswerGone>[0]): string {
  const { photo, error } = one;
  if (isAnswerGone(one)) return "The message that you answer was deleted. Sent again, yours goes without it.";
  if (error instanceof UnreadableFile) return "This file could not be read. Choose it again.";
  const special: Record<string, string> = photo && !photo.id ? UPLOAD_MESSAGES : {};
  return (error instanceof ApiError && special[error.reason]) || describeError(error);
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

function QuoteLine({ quote, me, onShow }: { quote: Quote; me: string; /** Undefined if the message is not loaded. */ onShow?: () => void }) {
  if (!quote.accountId) return <p className="chat-quote is-gone">Message not available</p>;
  const content = <><strong>{quote.accountId === me ? "You" : quote.name}</strong><span>{quote.photoId && <><Icon name="photo" />{!quote.text && "Photo"}</>}{quote.text}</span></>;
  const colour = `chat-quote colour-${ownColour(quote.accountId)}`;
  return onShow ? <button type="button" className={colour} onClick={onShow}><span className="sr-only">In reply to: </span>{content}</button> : <p className={colour}>{content}</p>;
}

function Bubble({ groupId, message, quote, me, zone, canWrite, wanted, isCurrent, isNew, onDeleted, onBlock, onReact, onDraft, onShowQuoted }: {
  groupId: string; message: Message; quote?: Quote; me: string; zone?: string; canWrite: boolean; wanted: string; isCurrent: boolean; isNew: boolean;
  onDeleted: () => void; onBlock: () => void; onReact: (kind: ReactionKind | undefined) => void; onDraft: (kind: Draft["kind"]) => void; onShowQuoted?: () => void;
}) {
  const { id, text, time, isDeleted, isEdited, photoId, reactions, accountId, name } = message;
  const ask = useRef<() => void>(null);
  const isMine = accountId === me;
  const start = text.slice(0, 60) || "Photo";
  const given = reactionOf(reactions, me);
  const items: PopItem[] = [
    ...(canWrite ? [{ label: "Reply", icon: "reply" as const, onSelect: () => onDraft("answer") }] : []),
    ...(text ? [{ label: "Copy", icon: "copy" as const, onSelect: () => void navigator.clipboard.writeText(text).then(() => toast("The message was copied."), () => undefined) }] : []),
    ...(isMine && canWrite && canEdit(message) ? [{ label: "Edit", icon: "edit" as const, onSelect: () => onDraft("edit") }] : []),
    ...(reactions.length ? [{ label: "Who reacted", icon: "people" as const, onSelect: () => toast(whoReacted(reactions, me)) }] : []),
    ...(isMine ? [{ label: "Delete", icon: "trash" as const, isDanger: true, onSelect: () => ask.current?.() }] : [{ label: "Block this person", icon: "block" as const, onSelect: onBlock }]),
  ];
  const bubble = (
    <div className={`bubble ${isDeleted ? "is-deleted" : ""} ${isCurrent ? "is-current" : ""} ${photoId ? "has-photo" : ""}`}>
      {quote && !isDeleted && <QuoteLine quote={quote} me={me} onShow={onShowQuoted} />}
      {photoId && <ChatPhoto groupId={groupId} photoId={photoId} label={text || `Photo by ${isMine ? "you" : name}`} />}
      <span className="bubble-text">{isDeleted ? "This message was deleted" : wanted ? piecesOf(text, wanted).map((piece, i) => (piece.isMatch ? <mark key={i}>{piece.text}</mark> : piece.text)) : text}</span>
      <span className="bubble-line">{isEdited && <span>edited</span>}<time dateTime={time}>{formatClock(time, zone)}</time>{isMine && !isDeleted && <Sent />}</span>
      {!isDeleted && (
        <PopMenu
          label={`${isMine ? "Options for your message" : "Options for the message"}: ${start}`} className="bubble-menu" items={items}
          choices={canWrite ? REACTIONS.map(({ kind, emoji, name }) => ({ text: emoji, name, isChosen: kind === given, onSelect: () => onReact(kind === given ? undefined : kind) })) : []}
        >
          <Icon name="down" />
        </PopMenu>
      )}
    </div>
  );
  return (
    // What arrives from somebody else pops up. One's own message did that already while it was being sent.
    <li data-message={id} className={isNew ? (isMine ? "is-sent" : "is-new") : undefined}>
      {isDeleted || !isMine ? bubble : (
        <ConfirmAction
          label="Delete" title="Delete this message?" confirm="Delete" confirming="Deleting…"
          ask={ask} trigger={<SwipeRow icon="trash" onSwipe={() => ask.current?.()}>{bubble}</SwipeRow>}
          perform={(api, key) => unwrap(api.DELETE("/v1/groups/{groupId}/messages/{messageId}", { params: { path: { groupId, messageId: id }, header: withKey(key) } }))}
          onDone={onDeleted}
        >
          It disappears for everybody in the group. Somebody may have read it already.{photoId && " The photo stays in the album."} This cannot be undone.
        </ConfirmAction>
      )}
      {reactions.length > 0 && !isDeleted && (
        <div role="group" aria-label="Reactions" className="chat-reactions">
          {reactions.map(({ kind, people }) => {
            const who = people.map((one) => (one.accountId === me ? "You" : one.name)).join(", ");
            return <button key={kind} type="button" disabled={!canWrite} aria-pressed={kind === given} aria-label={`${emojiOf(kind)} ${who}`} title={who} onClick={() => onReact(kind === given ? undefined : kind)}>{emojiOf(kind)} {people.length}</button>;
          })}
        </div>
      )}
    </li>
  );
}

/** One tick: the server has it. CircleUp does not know who read it, so there is no second one. */
function Sent() {
  return <><svg viewBox="0 0 24 24" aria-hidden="true" className="sent-mark" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.500l4.500 4.500L19 7.500" pathLength="1" /></svg><span className="sr-only">Sent</span></>;
}
