"use client";

import { type KeyboardEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useIsReady } from "@/components/button";
import { Icon } from "@/components/icon";

/** The magnifier grows into a field. It searches the messages that are loaded, and says so when there are older ones. */
export function ChatSearch({ text, at, count, hasOlder, isLoadingOlder, onSearch, onMove, onLoadOlder }: {
  text: string;
  /** Which match is shown, counted from the newest one. */
  at: number;
  count: number; hasOlder: boolean; isLoadingOlder: boolean;
  onSearch: (text: string) => void; onMove: (at: number) => void; onLoadOlder: () => void;
}) {
  const isReady = useIsReady();
  const [isOpen, setOpen] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  function close() {
    setOpen(false);
    onSearch("");
    button.current?.focus();
  }
  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape") close();
    if (event.key === "Enter" && count) onMove((at + (event.shiftKey ? count - 1 : 1)) % count);
  }
  return (
    <div role="search" className={`grow-search ${isOpen ? "is-open" : ""}`}>
      <button
        ref={button} type="button" disabled={!isReady} aria-label={isOpen ? "Close the search" : "Search the messages"} aria-expanded={isOpen}
        onClick={() => { if (isOpen) close(); else { flushSync(() => setOpen(true)); field.current?.focus(); } }}
      >
        <Icon name={isOpen ? "close" : "search"} />
      </button>
      <input ref={field} type="search" aria-label="Search the messages" placeholder="Search" maxLength={100} inert={!isOpen} value={text} onChange={(event) => onSearch(event.target.value.trimStart())} onKeyDown={onKeyDown} />
      {isOpen && text && (
        <div className="grow-search-result">
          <span role="status">{count ? `${at + 1} of ${count}` : "Nothing found"}</span>
          {hasOlder && <button type="button" className="is-text" disabled={isLoadingOlder} onClick={onLoadOlder}>{isLoadingOlder ? "Loading…" : "Look further back"}</button>}
          <button type="button" aria-label="Older match" disabled={count < 2} onClick={() => onMove((at + 1) % count)}><Icon name="up" /></button>
          <button type="button" aria-label="Newer match" disabled={count < 2} onClick={() => onMove((at + count - 1) % count)}><Icon name="down" /></button>
        </div>
      )}
    </div>
  );
}
