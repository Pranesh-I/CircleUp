"use client";

import { type ChangeEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { useIsReady } from "@/components/button";
import { ErrorNotice } from "@/components/error-notice";
import { Icon } from "@/components/icon";
import { previewOf } from "@/components/photo-preview";
import { type PopItem, PopMenu } from "@/components/pop-menu";
import { Notice } from "@/components/ui";
import { type Message, MESSAGE_LENGTH } from "@/lib/chat";
import { photoProblem } from "@/lib/photo-upload";
import type { ChosenPhoto } from "./use-chat";

/** More at once would hide the conversation. */
const MOST_PHOTOS = 10;

export interface PhotoLimits { types: string[]; maximumBytes: number }
/** What the next message is about, if it is about one. */
export interface Draft { kind: "answer" | "edit"; message: Message; /** Of whoever wrote it. */ name: string }

export function Composer({ base, groupName, limits, draft, onEnd, onSend, onEdit }: {
  base: string; groupName: string; /** Undefined: no photos here. */ limits?: PhotoLimits; draft?: Draft; onEnd: () => void;
  onSend: (text: string, photos: ChosenPhoto[]) => void; onEdit: (message: Message, text: string) => Promise<void>;
}) {
  const isReady = useIsReady();
  const [text, setText] = useState("");
  /** Apart from the text above, which is still there after the change. */
  const [change, setChange] = useState<{ id: string; text: string; isSaving?: boolean; error?: unknown }>();
  const [photos, setPhotos] = useState<ChosenPhoto[]>([]);
  const [problem, setProblem] = useState<string>();
  const field = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const edited = draft?.kind === "edit" ? draft.message : undefined;
  const own = edited && change?.id === edited.id ? change : undefined;
  const words = edited ? own?.text ?? edited.text : text;
  const about = draft && `${draft.kind} ${draft.message.id}`;
  useEffect(() => { if (about) field.current?.focus(); }, [about]);
  const isEmpty = !words.trim() && !(edited ? edited.photoId : photos.length);

  function write(next: string) {
    if (edited) setChange({ id: edited.id, text: next });
    else setText(next);
  }

  async function send() {
    field.current?.focus();
    if (isEmpty || own?.isSaving) return;
    if (!edited) {
      onSend(text.trim(), photos);
      setText("");
      setPhotos([]);
      setProblem(undefined);
      return;
    }
    setChange({ id: edited.id, text: words, isSaving: true });
    try {
      if (words.trim() !== edited.text) await onEdit(edited, words.trim());
      setChange(undefined);
      onEnd();
    } catch (error) {
      setChange({ id: edited.id, text: words, error });
    }
  }

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const files = [...event.currentTarget.files ?? []];
    event.currentTarget.value = ""; // So that the same photo can be chosen again.
    const problems = files.map((file) => ({ file, problem: photoProblem(file, { types: limits!.types, bytes: limits!.maximumBytes }) }));
    const fitting = problems.filter((one) => !one.problem).map(({ file }) => file);
    const room = MOST_PHOTOS - photos.length;
    setProblem([...problems.flatMap((one) => (one.problem ? [`${one.file.name}: ${one.problem}`] : [])), ...(fitting.length > room ? [`At most ${MOST_PHOTOS} photos can be sent at once.`] : [])].join(" ") || undefined);
    field.current?.focus();
    // One after the other: large photos need much memory while they are read.
    for (const file of fitting.slice(0, room)) {
      const preview = await previewOf(file);
      setPhotos((all) => [...all, { file, preview }]);
    }
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape" && draft && !event.nativeEvent.isComposing) return onEnd();
    // With a keyboard, Enter sends. On a touch screen it is the only way to a new line. While somebody composes a character, it only chooses it.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || matchMedia("(pointer: coarse)").matches) return;
    event.preventDefault();
    void send();
  }

  const items: PopItem[] = [
    ...(limits ? [{ label: "Photo", icon: "photo" as const, onSelect: () => picker.current!.click() }] : []),
    { label: "Expense", icon: "money", href: `${base}/expenses/new` }, { label: "Event", icon: "event", href: `${base}/events/new` },
    { label: "Poll", icon: "poll", href: `${base}/events/polls/new` }, { label: "Place on the map", icon: "map", href: `${base}/location` },
  ];
  return (
    <>
      <ErrorNotice error={own?.error} messages={{ FAILED_PRECONDITION: "A message can be edited for 15 minutes. This one is older now.", NOT_FOUND: "This message was deleted." }} />
      {problem && <Notice tone="danger">{problem}</Notice>}
      {draft && (
        <div className="chat-draft">
          <Icon name={edited ? "edit" : "reply"} />
          <p><strong>{edited ? "Edit your message" : `Reply to ${draft.name}`}</strong><span>{draft.message.text || "Photo"}</span></p>
          <button type="button" aria-label={edited ? "Stop editing" : "Do not reply"} onClick={() => { onEnd(); field.current?.focus(); }}><Icon name="close" /></button>
        </div>
      )}
      {!edited && photos.length > 0 && (
        <ul aria-label="Chosen photos" className="chat-chosen">
          {photos.map((photo, i) => (
            <li key={i}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a copy that exists only on this page */}
              {photo.preview ? <img src={photo.preview} alt={photo.file.name} /> : <span>{photo.file.name}</span>}
              <button type="button" aria-label={`Remove ${photo.file.name}`} onClick={() => setPhotos(photos.filter((one) => one !== photo))}><Icon name="close" /></button>
            </li>
          ))}
        </ul>
      )}
      <form className="chat-composer" onSubmit={(event) => { event.preventDefault(); void send(); }}>
        {!edited && <PopMenu label="Add something else" className="chat-plus" items={items}><Icon name="plus" /></PopMenu>}
        {limits && <input ref={picker} type="file" multiple hidden aria-label="Photos for this chat" accept={limits.types.join(",")} onChange={(event) => void choose(event)} />}
        <textarea
          ref={field} rows={1} aria-label={edited ? "Edit your message" : `Message ${groupName}`} placeholder={edited ? "Edit your message" : photos.length ? "Add a caption" : `Message ${groupName}`} maxLength={MESSAGE_LENGTH} disabled={!isReady} readOnly={own?.isSaving} autoComplete="off"
          value={words} onChange={(event) => write(event.target.value)} onKeyDown={onKeyDown}
        />
        <button type="submit" aria-label={edited ? "Save" : "Send"} className="chat-send" disabled={!isReady || isEmpty || own?.isSaving}><Icon name={edited ? "check" : "send"} /></button>
      </form>
    </>
  );
}
